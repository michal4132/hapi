import type { Socket } from 'socket.io-client'
import {
    RunnerTerminalOpenPayloadSchema, TerminalClosePayloadSchema,
    TerminalResizePayloadSchema, TerminalWritePayloadSchema,
    type ClientToServerEvents, type ServerToClientEvents,
} from '@hapi/protocol'
import { MachinePathPolicy } from '@/api/machinePathPolicy'
import { TerminalManager } from './TerminalManager'

const MAX_REPLAY_CHARS = 256 * 1024
const DEFAULT_IDLE_MS = 24 * 60 * 60_000

type Entry = { manager: TerminalManager; buffer: string; terminalId: string; ready: boolean }

/** Lives with the runner, independently of agent and transport lifetimes. */
export class RunnerTerminals {
    private readonly entries = new Map<string, Entry>()
    private stopped = false
    private readonly pendingOpens = new Map<string, symbol>()

    constructor(private readonly policy: MachinePathPolicy, private readonly onChanged: () => void = () => {}) {}

    get sessionIds(): string[] {
        return [...this.entries].filter(([, entry]) => entry.ready).map(([id]) => id).sort()
    }

    attach(socket: Socket<ServerToClientEvents, ClientToServerEvents>): void {
        socket.on('runner-terminal:open', async (input) => {
            const parsed = RunnerTerminalOpenPayloadSchema.safeParse(input)
            if (!parsed.success || this.stopped) return
            const { sessionId, terminalId, directory, cols, rows } = parsed.data
            const error = (message: string) => {
                if (socket.connected) socket.emit('terminal:error', { sessionId, terminalId, message })
            }
            // Canonical identity also prevents clients opening multiple shells by
            // inventing IDs. The hub derives the path from session metadata.
            if (terminalId !== `user-${sessionId}`) return error('Invalid terminal identity.')
            const attempt = Symbol()
            this.pendingOpens.set(sessionId, attempt)
            const allowed = await this.policy.allowsSpawn(directory)
            if (this.pendingOpens.get(sessionId) !== attempt) return
            this.pendingOpens.delete(sessionId)
            if (this.stopped || !socket.connected) return
            if (!allowed) return error('Directory is outside workspace roots.')
            let entry = this.entries.get(sessionId)
            if (!entry) {
                const configuredMax = Number(process.env.HAPI_TERMINAL_MAX_TERMINALS ?? 32)
                const max = Number.isInteger(configuredMax) && configuredMax > 0 ? configuredMax : 32
                if (this.entries.size >= max) return error(`Too many terminals open on this machine (max ${max}).`)
                const configuredIdle = Number(process.env.HAPI_TERMINAL_IDLE_TIMEOUT_MS ?? DEFAULT_IDLE_MS)
                const idleTimeoutMs = Number.isFinite(configuredIdle) && configuredIdle >= 0 ? configuredIdle : DEFAULT_IDLE_MS
                const created: Entry = {
                    buffer: '',
                    terminalId,
                    ready: false,
                    manager: new TerminalManager({
                        sessionId,
                        getSessionPath: () => directory,
                        maxTerminals: 1,
                        idleTimeoutMs,
                        env: { HAPI_SESSION_ID: sessionId },
                        onReady: payload => {
                            if (this.entries.get(sessionId) !== created) return
                            if (!created.ready) {
                                created.ready = true
                                this.onChanged()
                            }
                            if (!socket.connected) return
                            // Reset/replay precedes ready and all subsequent live output.
                            socket.emit('terminal:replay', { ...payload, data: created.buffer })
                            socket.emit('terminal:ready', payload)
                        },
                        onOutput: payload => {
                            if (this.entries.get(sessionId) !== created) return
                            created.buffer = (created.buffer + payload.data).slice(-MAX_REPLAY_CHARS)
                            // Never queue unlimited output in Socket.IO during outages.
                            if (socket.connected) socket.emit('terminal:output', payload)
                        },
                        onExit: payload => {
                            if (this.entries.get(sessionId) !== created) return
                            this.entries.delete(sessionId)
                            this.onChanged()
                            if (socket.connected) socket.emit('terminal:exit', payload)
                        },
                        onError: payload => {
                            if (this.entries.get(sessionId) !== created) return
                            this.entries.delete(sessionId)
                            this.onChanged()
                            created.manager.closeAll()
                            if (socket.connected) socket.emit('terminal:error', payload)
                        },
                    })
                }
                entry = created
                this.entries.set(sessionId, entry)
            }
            entry.manager.create(terminalId, cols, rows)
        })
        socket.on('terminal:write', input => {
            const parsed = TerminalWritePayloadSchema.safeParse(input)
            if (parsed.success) this.owned(parsed.data.sessionId, parsed.data.terminalId)?.manager.write(parsed.data.terminalId, parsed.data.data)
        })
        socket.on('terminal:resize', input => {
            const parsed = TerminalResizePayloadSchema.safeParse(input)
            if (parsed.success) this.owned(parsed.data.sessionId, parsed.data.terminalId)?.manager.resize(parsed.data.terminalId, parsed.data.cols, parsed.data.rows)
        })
        socket.on('terminal:close', input => {
            const parsed = TerminalClosePayloadSchema.safeParse(input)
            if (!parsed.success) return
            if (parsed.data.terminalId === `user-${parsed.data.sessionId}`) this.pendingOpens.delete(parsed.data.sessionId)
            const entry = this.owned(parsed.data.sessionId, parsed.data.terminalId)
            if (!entry) return
            this.entries.delete(parsed.data.sessionId)
            this.onChanged()
            entry.manager.closeAll()
        })
    }

    private owned(sessionId: string, terminalId: string): Entry | undefined {
        const entry = this.entries.get(sessionId)
        return entry?.terminalId === terminalId ? entry : undefined
    }

    shutdown(): void {
        this.stopped = true
        this.pendingOpens.clear()
        for (const entry of this.entries.values()) entry.manager.closeAll()
        this.entries.clear()
    }
}

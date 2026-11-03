import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '@hapi/protocol'
import { MachinePathPolicy } from '@/api/machinePathPolicy'
import type { TerminalManager } from './TerminalManager'

const created = vi.hoisted(() => [] as Array<{
    options: ConstructorParameters<typeof TerminalManager>[0]
    create: ReturnType<typeof vi.fn>
    write: ReturnType<typeof vi.fn>
    resize: ReturnType<typeof vi.fn>
    closeAll: ReturnType<typeof vi.fn>
}>)
vi.mock('./TerminalManager', () => ({
    TerminalManager: class {
        create = vi.fn((terminalId: string) => this.options.onReady({ sessionId: this.options.sessionId, terminalId }))
        write = vi.fn()
        resize = vi.fn()
        closeAll = vi.fn()
        constructor(readonly options: ConstructorParameters<typeof TerminalManager>[0]) { created.push(this) }
    },
}))
import { RunnerTerminals } from './RunnerTerminals'

class FakeSocket {
    connected = true
    events: Array<{ event: string; data: unknown }> = []
    handlers = new Map<string, (data: unknown) => unknown>()
    on(event: string, handler: (data: unknown) => unknown) { this.handlers.set(event, handler) }
    emit(event: string, data: unknown) { this.events.push({ event, data }) }
    async trigger(event: string, data: unknown) { await this.handlers.get(event)?.(data) }
}
const open = { sessionId: 's1', terminalId: 'user-s1', directory: '/workspace', cols: 80, rows: 24 }
function harness(allowed = true) {
    const socket = new FakeSocket()
    const policy = new MachinePathPolicy()
    vi.spyOn(policy, 'allowsSpawn').mockResolvedValue(allowed)
    const terminals = new RunnerTerminals(policy)
    terminals.attach(socket as unknown as Socket<ServerToClientEvents, ClientToServerEvents>)
    return { socket, terminals, policy }
}

describe('runner-owned terminals', () => {
    beforeEach(() => { created.length = 0; vi.unstubAllEnvs() })

    it('reports live shell identity until close or process exit, including while disconnected', async () => {
        const socket = new FakeSocket()
        const policy = new MachinePathPolicy()
        vi.spyOn(policy, 'allowsSpawn').mockResolvedValue(true)
        const changed = vi.fn()
        const terminals = new RunnerTerminals(policy, changed)
        terminals.attach(socket as unknown as Socket<ServerToClientEvents, ClientToServerEvents>)
        expect(terminals.sessionIds).toEqual([])
        await socket.trigger('runner-terminal:open', open)
        expect(terminals.sessionIds).toEqual(['s1'])
        expect(changed).toHaveBeenCalledTimes(1)
        socket.connected = false
        expect(terminals.sessionIds).toEqual(['s1'])
        socket.connected = true
        await socket.trigger('runner-terminal:open', open)
        expect(changed).toHaveBeenCalledTimes(1)
        await socket.trigger('terminal:close', open)
        expect(terminals.sessionIds).toEqual([])
        expect(changed).toHaveBeenCalledTimes(2)
        await socket.trigger('runner-terminal:open', open)
        created[1].options.onExit({ sessionId: 's1', terminalId: 'user-s1', code: 0, signal: null })
        expect(terminals.sessionIds).toEqual([])
        expect(changed).toHaveBeenCalledTimes(4)
        terminals.shutdown()
    })

    it('reattaches to the same shell and replays output accumulated while disconnected', async () => {
        const { socket, terminals } = harness()
        await socket.trigger('runner-terminal:open', open)
        socket.connected = false
        socket.events.length = 0
        created[0].options.onOutput({ sessionId: 's1', terminalId: 'user-s1', data: 'offline output\r\n' })
        expect(socket.events).toEqual([])
        socket.connected = true
        await socket.trigger('runner-terminal:open', { ...open, cols: 120 })
        expect(created).toHaveLength(1)
        expect(created[0].closeAll).not.toHaveBeenCalled()
        expect(created[0].create).toHaveBeenLastCalledWith('user-s1', 120, 24)
        expect(socket.events[0]).toEqual({ event: 'terminal:replay', data: { sessionId: 's1', terminalId: 'user-s1', data: 'offline output\r\n' } })
        expect(socket.events[1].event).toBe('terminal:ready')
        expect(created[0].options.env).toEqual({ HAPI_SESSION_ID: 's1' })
        terminals.shutdown()
    })

    it('closes a silent retained shell after reconnect even when idle expiry is disabled', async () => {
        vi.stubEnv('HAPI_TERMINAL_IDLE_TIMEOUT_MS', '0')
        const { socket, terminals } = harness()
        await socket.trigger('runner-terminal:open', open)
        await socket.trigger('runner-terminal:open', { ...open, sessionId: 'kept', terminalId: 'user-kept' })
        expect(created[0].options.idleTimeoutMs).toBe(0)

        socket.connected = false
        socket.events.length = 0
        expect(terminals.sessionIds).toEqual(['kept', 's1'])
        socket.connected = true
        // The hub reconciles the reconnect inventory and sends this command
        // without waiting for shell output or a browser to reattach.
        await socket.trigger('terminal:close', { sessionId: 's1', terminalId: 'user-s1' })
        expect(created[0].closeAll).toHaveBeenCalledOnce()
        expect(created[1].closeAll).not.toHaveBeenCalled()
        expect(terminals.sessionIds).toEqual(['kept'])
        expect(socket.events).toEqual([])
        terminals.shutdown()
    })

    it('checks workspace boundaries and rejects noncanonical identities', async () => {
        const { socket } = harness(false)
        await socket.trigger('runner-terminal:open', open)
        expect(created).toHaveLength(0)
        expect(socket.events[0].event).toBe('terminal:error')
        const other = harness()
        await other.socket.trigger('runner-terminal:open', { ...open, terminalId: 'invented' })
        expect(created).toHaveLength(0)
    })

    it('requires matching session and terminal identities for input and close', async () => {
        const { socket, terminals } = harness()
        await socket.trigger('runner-terminal:open', open)
        await socket.trigger('terminal:write', { sessionId: 's2', terminalId: 'user-s1', data: 'bad' })
        await socket.trigger('terminal:close', { sessionId: 's1', terminalId: 'other' })
        expect(created[0].write).not.toHaveBeenCalled()
        expect(created[0].closeAll).not.toHaveBeenCalled()
        await socket.trigger('terminal:write', { sessionId: 's1', terminalId: 'user-s1', data: 'pwd\r' })
        expect(created[0].write).toHaveBeenCalledWith('user-s1', 'pwd\r')
        await socket.trigger('terminal:close', open)
        expect(created[0].closeAll).toHaveBeenCalledOnce()
        await socket.trigger('runner-terminal:open', open)
        expect(created).toHaveLength(2)
        terminals.shutdown()
    })

    it('cancels a pending open when the terminal is closed before path validation finishes', async () => {
        const { socket, terminals, policy } = harness()
        let allow!: (value: boolean) => void
        vi.mocked(policy.allowsSpawn).mockReturnValue(new Promise(resolve => { allow = resolve }))
        const opening = socket.trigger('runner-terminal:open', open)
        await socket.trigger('terminal:close', open)
        allow(true)
        await opening
        expect(created).toHaveLength(0)
        terminals.shutdown()
    })

    it('does not forward late output or exit from a shell that has been replaced', async () => {
        const { socket, terminals } = harness()
        await socket.trigger('runner-terminal:open', open)
        await socket.trigger('terminal:close', open)
        await socket.trigger('runner-terminal:open', open)
        socket.events.length = 0
        created[0].options.onOutput({ sessionId: 's1', terminalId: 'user-s1', data: 'old output' })
        created[0].options.onExit({ sessionId: 's1', terminalId: 'user-s1', code: 0, signal: null })
        expect(socket.events).toEqual([])
        await socket.trigger('terminal:write', { ...open, data: 'new shell' })
        expect(created[1].write).toHaveBeenCalledWith('user-s1', 'new shell')
        terminals.shutdown()
    })

    it('supports configured idle expiry, releases failed shells, and caps machine resources', async () => {
        vi.stubEnv('HAPI_TERMINAL_MAX_TERMINALS', '1')
        vi.stubEnv('HAPI_TERMINAL_IDLE_TIMEOUT_MS', '0')
        const { socket, terminals } = harness()
        await socket.trigger('runner-terminal:open', open)
        expect(created[0].options.idleTimeoutMs).toBe(0)
        await socket.trigger('runner-terminal:open', { ...open, sessionId: 's2', terminalId: 'user-s2' })
        expect(created).toHaveLength(1)
        created[0].options.onError({ sessionId: 's1', terminalId: 'user-s1', message: 'Failed to spawn' })
        await socket.trigger('runner-terminal:open', open)
        expect(created).toHaveLength(2)
        terminals.shutdown()
        await socket.trigger('runner-terminal:open', open)
        expect(created).toHaveLength(2)
        expect(created[1].closeAll).toHaveBeenCalledOnce()
    })
})

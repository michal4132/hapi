import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { Store } from '../../../store'
import { RpcRegistry } from '../../rpcRegistry'
import type { CliSocketWithData } from '../../socketTypes'
import { TerminalRegistry } from '../../terminalRegistry'
import { registerCliHandlers } from './index'

class FakeRunnerSocket {
    readonly rooms = new Set<string>()
    readonly emitted: Array<{ event: string; data: unknown }> = []
    readonly handlers = new Map<string, (data: unknown, ack?: (response: unknown) => void) => void>()
    readonly data: { namespace: string }
    readonly handshake: { auth: { machineId?: string } }

    constructor(readonly id: string, namespace: string, machineId?: string) {
        this.data = { namespace }
        this.handshake = { auth: { machineId } }
    }

    on(event: string, handler: (data: unknown, ack?: (response: unknown) => void) => void): void {
        this.handlers.set(event, handler)
    }

    join(room: string): void { this.rooms.add(room) }
    emit(event: string, data: unknown): void { this.emitted.push({ event, data }) }
    to(): { emit: () => void } { return { emit: () => {} } }

    trigger(event: string, data?: unknown, ack?: (response: unknown) => void): void {
        this.handlers.get(event)?.(data, ack)
    }

    get closes(): unknown[] {
        return this.emitted.filter(({ event }) => event === 'terminal:close').map(({ data }) => data)
    }
}

describe('runner terminal reconciliation', () => {
    let store: Store
    let registry: TerminalRegistry

    beforeEach(() => {
        store = new Store(':memory:')
        registry = new TerminalRegistry()
        store.machines.getOrCreateMachine('runner', null, null, 'default')
    })

    afterEach(() => { store.close() })

    function connect(id: string, namespace = 'default', machineId: string | undefined = 'runner'): FakeRunnerSocket {
        const socket = new FakeRunnerSocket(id, namespace, machineId)
        const terminalNamespace = { sockets: new Map(), to: () => ({ emit: () => {} }) }
        registerCliHandlers(socket as unknown as CliSocketWithData, {
            io: { of: () => terminalNamespace } as never,
            store,
            rpcRegistry: new RpcRegistry(),
            terminalRegistry: registry
        })
        return socket
    }

    function advertise(socket: FakeRunnerSocket, runnerState: unknown, expectedVersion?: number) {
        const ack = mock()
        socket.trigger('machine-update-state', {
            machineId: 'runner',
            expectedVersion: expectedVersion ?? store.machines.getMachine('runner')!.runnerStateVersion,
            runnerState
        }, ack)
        return ack
    }

    it.each([false, true])('closes silent deleted-session shells on reconnect (hub restarted: %s)', (hubRestarted) => {
        const deleted = store.sessions.getOrCreateSession('deleted', null, null, 'default')
        const inactive = store.sessions.getOrCreateSession('inactive', null, null, 'default')
        const active = store.sessions.getOrCreateSession('active', null, null, 'default')
        store.sessions.setSessionActive(inactive.id, false, Date.now(), 'default')
        store.sessions.setSessionActive(active.id, true, Date.now(), 'default')
        const state = { status: 'running', terminalSessionIds: [deleted.id, inactive.id, active.id] }
        const oldSocket = connect('before-outage')
        advertise(oldSocket, state)
        expect(oldSocket.closes).toEqual([])
        registry.register(`user-${deleted.id}`, deleted.id, 'viewer', oldSocket.id)

        oldSocket.trigger('disconnect')
        expect(registry.get(`user-${deleted.id}`)).toBeNull()
        expect(store.sessions.deleteSession(deleted.id, 'default')).toBe(true)
        if (hubRestarted) registry = new TerminalRegistry()

        // No terminal output or viewer reattachment: the reconnect state
        // announcement alone must clean up, even with idle expiry disabled.
        const reconnected = connect('after-outage')
        const ack = advertise(reconnected, state)
        expect(ack).toHaveBeenCalledWith(expect.objectContaining({ result: 'success' }))
        expect(reconnected.closes).toEqual([{ sessionId: deleted.id, terminalId: `user-${deleted.id}` }])
        expect(oldSocket.closes).toEqual([])
    })

    it('waits for an accepted state update before reconciling a stale reconnect report', () => {
        const socket = connect('runner-socket')
        const staleVersion = store.machines.getMachine('runner')!.runnerStateVersion
        advertise(socket, { status: 'running', terminalSessionIds: [] })
        const state = { status: 'running', terminalSessionIds: ['deleted'] }
        const rejected = advertise(socket, state, staleVersion)
        expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ result: 'version-mismatch' }))
        expect(socket.closes).toEqual([])

        advertise(socket, state)
        expect(socket.closes).toEqual([{ sessionId: 'deleted', terminalId: 'user-deleted' }])
    })

    it('checks sessions in the runner namespace and sends cleanup only to that runner', () => {
        const foreign = store.sessions.getOrCreateSession('foreign', null, null, 'other')
        store.machines.getOrCreateMachine('foreign-runner', null, null, 'other')
        const foreignSocket = connect('foreign-socket', 'other', 'foreign-runner')
        const socket = connect('runner-socket')
        advertise(socket, { status: 'running', terminalSessionIds: [foreign.id] })
        expect(socket.closes).toEqual([{ sessionId: foreign.id, terminalId: `user-${foreign.id}` }])
        expect(foreignSocket.closes).toEqual([])
        expect(store.sessions.getSessionByNamespace(foreign.id, 'other')).not.toBeNull()
    })

    it('does not reconcile reports for a machine outside the socket namespace', () => {
        const socket = connect('foreign-socket', 'other')
        const ack = advertise(socket, { status: 'running', terminalSessionIds: ['deleted'] })
        expect(ack).toHaveBeenCalledWith({ result: 'error', reason: 'access-denied' })
        expect(socket.closes).toEqual([])
    })

    it('does not send terminal commands to a socket bound to a different machine', () => {
        store.machines.getOrCreateMachine('other-runner', null, null, 'default')
        const socket = connect('other-socket', 'default', 'other-runner')
        advertise(socket, { status: 'running', terminalSessionIds: ['deleted'] })
        expect(socket.closes).toEqual([])
    })

    it.each([null, { status: 'running' }, { status: 'running', terminalSessionIds: [123] }])(
        'ignores absent or malformed terminal inventories: %j', (state) => {
            const socket = connect('runner-socket')
            advertise(socket, state)
            expect(socket.closes).toEqual([])
        }
    )
})

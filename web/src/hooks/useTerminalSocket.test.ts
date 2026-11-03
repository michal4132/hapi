import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

class FakeSocket {
    connected = false
    auth: unknown
    readonly emitted: Array<{ event: string; data: unknown }> = []
    private readonly handlers = new Map<string, (arg?: unknown) => void>()
    constructor(auth: unknown) { this.auth = auth }
    on(event: string, handler: (arg?: unknown) => void) { this.handlers.set(event, handler); return this }
    emit(event: string, data: unknown) { this.emitted.push({ event, data }); return this }
    connect() { this.connected = true; this.handlers.get('connect')?.() }
    disconnect() { this.connected = false; this.handlers.get('disconnect')?.('io client disconnect') }
    trigger(event: string, payload: unknown) { this.handlers.get(event)?.(payload) }
    loseTransport() { this.connected = false; this.handlers.get('disconnect')?.('transport close') }
    removeAllListeners() { this.handlers.clear() }
}
let lastSocket: FakeSocket
vi.mock('socket.io-client', () => ({
    Manager: class {
        socket(_namespace: string, options: { auth: unknown }) {
            lastSocket = new FakeSocket(options.auth)
            return lastSocket
        }
    }
}))
import { useTerminalSocket } from './useTerminalSocket'
const options = { baseUrl: 'http://localhost:3000', token: 'token', sessionId: 's1', terminalId: 't1' }
const closes = () => lastSocket.emitted.filter(event => event.event === 'terminal:close')

describe('useTerminalSocket lifecycle', () => {
    beforeEach(() => vi.clearAllMocks())

    it('detaches the terminal when leaving and makes repeated cleanup harmless', () => {
        const { result, unmount } = renderHook(() => useTerminalSocket(options))
        act(() => result.current.connect(80, 24))
        act(() => result.current.disconnect())
        unmount()
        expect(closes()).toEqual([])
        expect(lastSocket.connected).toBe(false)
    })

    it('preserves the PTY on unmount even without an explicit caller disconnect', () => {
        const { result, unmount } = renderHook(() => useTerminalSocket(options))
        act(() => result.current.connect(80, 24))
        unmount()
        expect(closes()).toHaveLength(0)
    })

    it('detaches when session refs have already changed', () => {
        const { result, rerender } = renderHook(props => useTerminalSocket(props), { initialProps: options })
        act(() => result.current.connect(80, 24))
        rerender({ ...options, sessionId: 's2', terminalId: 't2' })
        act(() => result.current.disconnect())
        expect(closes()).toEqual([])
    })

    it('only closes the shell through the explicit close action', () => {
        const { result, unmount } = renderHook(() => useTerminalSocket(options))
        act(() => result.current.connect(80, 24))
        act(() => result.current.close())
        unmount()
        expect(closes()).toEqual([{ event: 'terminal:close', data: { terminalId: 't1' } }])
    })

    it('preserves the same terminal across transient transport loss and token refresh', () => {
        const { result, rerender } = renderHook(props => useTerminalSocket(props), { initialProps: options })
        act(() => result.current.connect(80, 24))
        act(() => lastSocket.loseTransport())
        act(() => lastSocket.connect())
        rerender({ ...options, token: 'refreshed' })
        expect(closes()).toEqual([])
        expect(lastSocket.emitted.filter(event => event.event === 'terminal:create')).toEqual(
            Array.from({ length: 3 }, () => ({ event: 'terminal:create', data: {
                sessionId: 's1', terminalId: 't1', cols: 80, rows: 24
            } }))
        )
    })

    it('requires deliberate takeover and disables input after another device takes control', () => {
        const { result, unmount } = renderHook(() => useTerminalSocket(options))
        act(() => result.current.connect(80, 24))
        act(() => lastSocket.trigger('terminal:occupied', { terminalId: 't1' }))
        expect(result.current.state).toMatchObject({ status: 'error', inUse: true })
        act(() => result.current.write('blocked'))
        expect(lastSocket.emitted.some(event => event.event === 'terminal:write')).toBe(false)
        act(() => lastSocket.loseTransport())
        act(() => lastSocket.connect())
        expect(lastSocket.emitted.filter(event => event.event === 'terminal:create')).toHaveLength(1)
        act(() => result.current.connect(100, 30, true))
        expect(lastSocket.emitted.at(-1)).toMatchObject({ event: 'terminal:create', data: { takeover: true } })
        unmount()
    })

    it('retries a disconnected runner and clears retry work on unmount', () => {
        vi.useFakeTimers()
        try {
            const { result, unmount } = renderHook(() => useTerminalSocket(options))
            act(() => result.current.connect(80, 24))
            act(() => lastSocket.trigger('terminal:error', { terminalId: 't1', message: 'Runner disconnected', recoverable: true }))
            act(() => vi.advanceTimersByTime(2000))
            expect(lastSocket.emitted.filter(event => event.event === 'terminal:create')).toHaveLength(2)
            act(() => lastSocket.trigger('terminal:error', { terminalId: 't1', message: 'Runner disconnected', recoverable: true }))
            unmount()
            act(() => vi.advanceTimersByTime(2000))
            expect(lastSocket.emitted.filter(event => event.event === 'terminal:create')).toHaveLength(2)
        } finally {
            vi.useRealTimers()
        }
    })

    it('does not queue an undeliverable close on a disconnected socket', () => {
        const { result, unmount } = renderHook(() => useTerminalSocket(options))
        act(() => result.current.connect(80, 24))
        act(() => lastSocket.loseTransport())
        unmount()
        expect(closes()).toEqual([])
    })
})

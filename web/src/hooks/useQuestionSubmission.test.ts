import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type ApiClient } from '@/api/client'
import { useQuestionSubmission } from './useQuestionSubmission'

function setup() {
    const api = {} as ApiClient
    const props = { api, sessionId: 'session', requestId: 'request' }
    return { props, ...renderHook(p => useQuestionSubmission(p.api, p.sessionId, p.requestId), { initialProps: props }) }
}

describe('question submission receipts', () => {
    it('blocks duplicate submissions and retains success across remounts with stale pending data', async () => {
        const { props, result, unmount } = setup()
        let resolve!: () => void
        const action = vi.fn(() => new Promise<void>(done => { resolve = done }))
        const refresh = vi.fn()
        let pending!: ReturnType<typeof result.current.submit>
        act(() => { pending = result.current.submit(action, refresh) })
        expect(result.current.status).toBe('submitting')
        await act(async () => { await result.current.submit(action, refresh) })
        expect(action).toHaveBeenCalledTimes(1)
        await act(async () => { resolve(); await pending })
        expect(result.current.status).toBe('submitted')
        expect(refresh).toHaveBeenCalledOnce()
        unmount()
        const restored = renderHook(() => useQuestionSubmission(props.api, props.sessionId, props.requestId))
        expect(restored.result.current.status).toBe('submitted')
        await act(async () => { await restored.result.current.submit(action, refresh) })
        expect(action).toHaveBeenCalledTimes(1)
    })

    it.each([
        [404, 'Request not found'],
        [409, 'Permission request is no longer active: request'],
    ])('dismisses a confirmed stale request (%s) and refreshes', async (status, error) => {
        const { result } = setup()
        const refresh = vi.fn()
        await act(async () => {
            await result.current.submit(async () => { throw new ApiError('HTTP error', status, undefined, JSON.stringify({ error })) }, refresh)
        })
        expect(result.current.status).toBe('gone')
        expect(refresh).toHaveBeenCalledOnce()
    })

    it.each([
        new Error('Network error'),
        new ApiError('Session not found', 404, undefined, '{"error":"Session not found"}'),
        new ApiError('Unauthorized', 401),
        new ApiError('Conflict', 409, undefined, '{"error":"Another conflict"}'),
    ])('keeps genuine failures retryable: %s', async error => {
        const { result } = setup()
        const refresh = vi.fn()
        await act(async () => {
            await expect(result.current.submit(async () => { throw error }, refresh)).rejects.toBe(error)
        })
        expect(result.current.status).toBe('idle')
        expect(refresh).not.toHaveBeenCalled()
        await act(async () => { await result.current.submit(async () => {}, refresh) })
        expect(result.current.status).toBe('submitted')
    })

    it('does not reopen an accepted answer when refresh fails, and scopes receipts by session/request/client', async () => {
        const { result, rerender, props } = setup()
        await act(async () => { await result.current.submit(async () => {}, () => { throw new Error('Refresh failed') }) })
        expect(result.current.status).toBe('submitted')
        rerender({ ...props, requestId: 'new-request' })
        expect(result.current.status).toBe('idle')
        rerender({ ...props, sessionId: 'new-session' })
        expect(result.current.status).toBe('idle')
        rerender({ ...props, api: {} as ApiClient })
        expect(result.current.status).toBe('idle')
    })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { RPC_TARGET_MISSING_ERROR_CODE } from '@hapi/protocol/rpcMethods'
import { ApiError, type ApiClient } from '@/api/client'
import { useCodexModels } from './useCodexModels'

function wrapper(queryClient: QueryClient) {
    return ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
}

function createQueryClient(): QueryClient {
    return new QueryClient({
        defaultOptions: {
            queries: { retry: false, retryDelay: 0 }
        }
    })
}

describe('useCodexModels query scoping', () => {
    it.each([false, true])('recovers from a proxy failure without changing model source (preferSession=%s)', async (preferSession) => {
        const discover = vi.fn()
            .mockRejectedValueOnce(new ApiError('Bad Gateway', 502))
            .mockResolvedValueOnce({ success: true, models: [{ id: 'recovered', displayName: 'Recovered' }] })
        const unused = vi.fn()
        const api = {
            getSessionCodexModels: preferSession ? discover : unused,
            getMachineCodexModels: preferSession ? unused : discover,
        } as unknown as ApiClient
        const result = renderHook(() => useCodexModels({
            api, sessionId: 'session-1', machineId: 'machine-1', preferSession, enabled: true,
        }), { wrapper: wrapper(createQueryClient()) })
        await waitFor(() => expect(result.result.current.models[0]?.id).toBe('recovered'))
        expect(result.result.current.error).toBeNull()
        expect(discover).toHaveBeenCalledTimes(2)
        expect(unused).not.toHaveBeenCalled()
    })

    it.each([502, 503, 504])('stops retrying a persistent gateway failure (HTTP %s)', async (status) => {
        const discover = vi.fn(async () => { throw new ApiError('temporarily unavailable', status) })
        const result = renderHook(() => useCodexModels({
            api: { getMachineCodexModels: discover } as unknown as ApiClient,
            machineId: 'machine-1', enabled: true,
        }), { wrapper: wrapper(createQueryClient()) })
        await waitFor(() => expect(result.result.current.error).toBe('temporarily unavailable'))
        expect(discover).toHaveBeenCalledTimes(3)
    })

    it.each([403, 500])('does not retry permanent or application errors (HTTP %s)', async (status) => {
        const discover = vi.fn(async () => { throw new ApiError('model discovery failed', status) })
        const result = renderHook(() => useCodexModels({
            api: { getMachineCodexModels: discover } as unknown as ApiClient,
            machineId: 'machine-1', enabled: true,
        }), { wrapper: wrapper(createQueryClient()) })
        await waitFor(() => expect(result.result.current.error).toBe('model discovery failed'))
        expect(discover).toHaveBeenCalledTimes(1)
    })

    it('uses a shared session connection before machine discovery', async () => {
        const getMachineCodexModels = vi.fn()
        const getSessionCodexModels = vi.fn(async () => ({
            success: true,
            models: [{ id: 'session-model', displayName: 'Session Model', isDefault: true }]
        }))
        const api = { getMachineCodexModels, getSessionCodexModels } as unknown as ApiClient

        const result = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-1',
            machineId: 'machine-1',
            preferSession: true,
            enabled: true
        }), { wrapper: wrapper(createQueryClient()) })

        await waitFor(() => expect(result.result.current.models[0]?.id).toBe('session-model'))
        expect(getSessionCodexModels).toHaveBeenCalledWith('session-1')
        expect(getMachineCodexModels).not.toHaveBeenCalled()
    })

    it('uses machine discovery when a shared session has no model RPC', async () => {
        const getSessionCodexModels = vi.fn(async () => {
            throw new ApiError('session RPC unavailable', 503, RPC_TARGET_MISSING_ERROR_CODE)
        })
        const getMachineCodexModels = vi.fn(async () => ({
            success: true,
            models: [{ id: 'machine-model', displayName: 'Machine Model', isDefault: true }]
        }))
        const api = { getMachineCodexModels, getSessionCodexModels } as unknown as ApiClient

        const result = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-1',
            machineId: 'machine-1',
            preferSession: true,
            enabled: true
        }), { wrapper: wrapper(createQueryClient()) })

        await waitFor(() => expect(result.result.current.models[0]?.id).toBe('machine-model'))
        expect(getMachineCodexModels).toHaveBeenCalledTimes(1)
    })

    it('shares machine-backed discovery across sessions on the same machine', async () => {
        const getMachineCodexModels = vi.fn(async () => ({
            success: true,
            models: [{ id: 'gpt-5.5', displayName: 'GPT-5.5', isDefault: true }]
        }))
        const getSessionCodexModels = vi.fn()
        const api = {
            getMachineCodexModels,
            getSessionCodexModels
        } as unknown as ApiClient
        const queryClient = createQueryClient()
        const sharedWrapper = wrapper(queryClient)

        const first = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-1',
            machineId: 'machine-1',
            enabled: true
        }), { wrapper: sharedWrapper })
        const second = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-2',
            machineId: 'machine-1',
            enabled: true
        }), { wrapper: sharedWrapper })

        await waitFor(() => {
            expect(first.result.current.models[0]?.id).toBe('gpt-5.5')
            expect(second.result.current.models[0]?.id).toBe('gpt-5.5')
        })
        expect(getMachineCodexModels).toHaveBeenCalledTimes(1)
        expect(getSessionCodexModels).not.toHaveBeenCalled()
    })

    it('isolates session fallback catalogs after the machine target is missing', async () => {
        const getMachineCodexModels = vi.fn(async () => {
            throw new ApiError(
                'machine RPC unavailable',
                503,
                RPC_TARGET_MISSING_ERROR_CODE
            )
        })
        const getSessionCodexModels = vi.fn(async (sessionId: string) => ({
            success: true,
            models: [{ id: sessionId, displayName: sessionId, isDefault: true }]
        }))
        const api = {
            getMachineCodexModels,
            getSessionCodexModels
        } as unknown as ApiClient
        const queryClient = createQueryClient()
        const sharedWrapper = wrapper(queryClient)

        const first = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-1',
            machineId: 'machine-1',
            enabled: true
        }), { wrapper: sharedWrapper })
        const second = renderHook(() => useCodexModels({
            api,
            sessionId: 'session-2',
            machineId: 'machine-1',
            enabled: true
        }), { wrapper: sharedWrapper })

        await waitFor(() => {
            expect(first.result.current.models[0]?.id).toBe('session-1')
            expect(second.result.current.models[0]?.id).toBe('session-2')
        })
        expect(getSessionCodexModels.mock.calls.map(([sessionId]) => sessionId).sort()).toEqual([
            'session-1',
            'session-2'
        ])
    })
})

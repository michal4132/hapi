import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const routerMocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    historyBack: vi.fn(),
    canGoBack: false,
    pathname: '/sessions',
    search: {} as unknown,
}))

vi.mock('@tanstack/react-router', () => ({
    useNavigate: () => routerMocks.navigate,
    useRouter: () => ({ history: {
        back: routerMocks.historyBack,
        canGoBack: () => routerMocks.canGoBack,
    } }),
    useLocation: ({ select }: {
        select: (location: { pathname: string; search: unknown }) => unknown
    }) => select({ pathname: routerMocks.pathname, search: routerMocks.search }),
}))

import { getSessionFilesBackSearch, getSettingsBackTarget, useAppGoBack } from './useAppGoBack'

beforeEach(() => {
    routerMocks.navigate.mockReset()
    routerMocks.historyBack.mockReset()
    routerMocks.canGoBack = false
    routerMocks.pathname = '/sessions'
    routerMocks.search = {}
})

describe('getSettingsBackTarget', () => {
    it.each([
        ['/settings', '/sessions'],
        ['/settings/general', '/settings'],
        ['/settings/display', '/settings'],
        ['/settings/voice', '/settings'],
        ['/settings/voice/voices', '/settings/voice'],
        ['/settings/voice/advanced', '/settings/voice'],
        ['/sessions', null],
    ])('maps %s to %s', (pathname, target) => {
        expect(getSettingsBackTarget(pathname)).toBe(target)
    })
})

describe('getSessionFilesBackSearch', () => {
    it('preserves the directory tab and file search query', () => {
        expect(getSessionFilesBackSearch({
            path: 'encoded-path',
            tab: 'directories',
            query: '感',
        })).toEqual({
            tab: 'directories',
            query: '感',
        })
    })

    it('drops unrelated and invalid search values', () => {
        expect(getSessionFilesBackSearch({
            path: 'encoded-path',
            tab: 'changes',
            query: '',
        })).toEqual({})
        expect(getSessionFilesBackSearch(null)).toEqual({})
    })
})

describe('useAppGoBack screen navigation', () => {
    it.each([
        ['/sessions/session-1/file', '/sessions/session-1/files'],
        ['/sessions/session-1/files', '/sessions/session-1'],
        ['/sessions/session-1', '/sessions'],
        ['/sessions/new', '/sessions'],
        ['/settings', '/sessions'],
        ['/settings/voice/advanced', '/settings/voice'],
        ['/browse', '/sessions'],
    ])('uses the parent of %s even when history exists', (pathname, target) => {
        routerMocks.pathname = pathname
        routerMocks.canGoBack = true
        const { result } = renderHook(() => useAppGoBack())
        act(() => result.current())
        expect(routerMocks.historyBack).not.toHaveBeenCalled()
        expect(routerMocks.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: target, replace: true }))
    })
})

describe('useAppGoBack direct-link fallbacks', () => {
    it('returns to chat when a directly opened preview has chat origin', () => {
        routerMocks.pathname = '/sessions/session-1/file'
        routerMocks.search = { path: 'encoded-path', origin: 'chat' }
        const { result } = renderHook(() => useAppGoBack())

        act(() => result.current())

        expect(routerMocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/session-1',
            replace: true,
            resetScroll: false,
        })
        expect(routerMocks.historyBack).not.toHaveBeenCalled()
    })

    it('keeps returning file-browser previews to their previous file context', () => {
        routerMocks.pathname = '/sessions/session-1/file'
        routerMocks.search = {
            path: 'encoded-path',
            tab: 'directories',
            query: 'readme',
        }
        const { result } = renderHook(() => useAppGoBack())

        act(() => result.current())

        expect(routerMocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/session-1/files',
            search: {
                tab: 'directories',
                query: 'readme',
            },
            replace: true,
            resetScroll: false,
        })
        expect(routerMocks.historyBack).not.toHaveBeenCalled()
    })

    it.each([
        ['/sessions/new', '/sessions'],
        ['/sessions/session-1', '/sessions'],
        ['/sessions/session-1/files', '/sessions/session-1'],
        ['/sessions/session-1/terminal', '/sessions/session-1'],
        ['/browse', '/sessions'],
    ])('replaces %s with %s when there is no app history', (pathname, target) => {
        routerMocks.pathname = pathname
        const { result } = renderHook(() => useAppGoBack())

        act(() => result.current())

        expect(routerMocks.navigate).toHaveBeenCalledWith({
            to: target,
            replace: true,
            resetScroll: false,
        })
        expect(routerMocks.historyBack).not.toHaveBeenCalled()
    })

    it('uses the settings parent as a replacement fallback', () => {
        routerMocks.pathname = '/settings/voice/advanced'
        const { result } = renderHook(() => useAppGoBack())

        act(() => result.current())

        expect(routerMocks.navigate).toHaveBeenCalledWith({ to: '/settings/voice', replace: true })
        expect(routerMocks.historyBack).not.toHaveBeenCalled()
    })

    it('stays at the session list when there is no app history', () => {
        const { result } = renderHook(() => useAppGoBack())

        act(() => result.current())

        expect(routerMocks.historyBack).not.toHaveBeenCalled()
        expect(routerMocks.navigate).not.toHaveBeenCalled()
    })
})

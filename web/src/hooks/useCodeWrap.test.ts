import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { getInitialCodeWrap, useCodeWrap } from '@/hooks/useCodeWrap'

const STORAGE_KEY = 'hapi-code-wrap'

describe('useCodeWrap helpers', () => {
    beforeEach(() => {
        window.localStorage.clear()
    })

    it('defaults to off when nothing is stored', () => {
        expect(getInitialCodeWrap()).toBe(false)
    })

    it('reads a stored "1" as on', () => {
        window.localStorage.setItem(STORAGE_KEY, '1')

        expect(getInitialCodeWrap()).toBe(true)
    })

    it('treats any non-"1" stored value as off', () => {
        window.localStorage.setItem(STORAGE_KEY, 'garbage')

        expect(getInitialCodeWrap()).toBe(false)
    })
})

describe('useCodeWrap', () => {
    beforeEach(() => {
        window.localStorage.clear()
    })

    it('starts off by default', () => {
        const { result } = renderHook(() => useCodeWrap())

        expect(result.current.codeWrap).toBe(false)
    })

    it('turning on writes "1" to localStorage and updates state', () => {
        const { result } = renderHook(() => useCodeWrap())

        act(() => {
            result.current.setCodeWrap(true)
        })

        expect(result.current.codeWrap).toBe(true)
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe('1')
    })

    it('turning off removes the localStorage key and updates state', () => {
        window.localStorage.setItem(STORAGE_KEY, '1')
        const { result } = renderHook(() => useCodeWrap())
        expect(result.current.codeWrap).toBe(true)

        act(() => {
            result.current.setCodeWrap(false)
        })

        expect(result.current.codeWrap).toBe(false)
        expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
    })

    it('syncs across instances via the storage event', () => {
        const { result } = renderHook(() => useCodeWrap())
        expect(result.current.codeWrap).toBe(false)

        act(() => {
            window.localStorage.setItem(STORAGE_KEY, '1')
            window.dispatchEvent(new StorageEvent('storage', {
                key: STORAGE_KEY,
                newValue: '1',
            }))
        })

        expect(result.current.codeWrap).toBe(true)
    })

    it('ignores storage events for unrelated keys', () => {
        const { result } = renderHook(() => useCodeWrap())

        act(() => {
            window.dispatchEvent(new StorageEvent('storage', {
                key: 'hapi-some-other-key',
                newValue: '1',
            }))
        })

        expect(result.current.codeWrap).toBe(false)
    })

    it('syncs across multiple hook instances in the same tab (e.g. two CodeBlocks)', () => {
        // Same-tab localStorage writes do NOT fire a `storage` event in the
        // same document (the spec only fires it in *other* browsing
        // contexts), so this instance must learn about the toggle through
        // an in-memory channel, not just the storage listener.
        const a = renderHook(() => useCodeWrap())
        const b = renderHook(() => useCodeWrap())

        act(() => {
            a.result.current.setCodeWrap(true)
        })

        expect(a.result.current.codeWrap).toBe(true)
        expect(b.result.current.codeWrap).toBe(true)

        act(() => {
            b.result.current.setCodeWrap(false)
        })

        expect(a.result.current.codeWrap).toBe(false)
        expect(b.result.current.codeWrap).toBe(false)
    })
})

describe('independent terminal wrapping', () => {
    const terminalKey = 'hapi-terminal-wrap'

    beforeEach(() => window.localStorage.clear())

    it('defaults terminal wrapping to off even when code/diff wrapping is on', () => {
        window.localStorage.setItem(STORAGE_KEY, '1')
        const terminal = renderHook(() => useCodeWrap('terminal'))

        expect(getInitialCodeWrap('terminal')).toBe(false)
        expect(terminal.result.current.codeWrap).toBe(false)
    })

    it('restores terminal wrapping independently of the code/diff preference', () => {
        window.localStorage.setItem(terminalKey, '1')
        const terminal = renderHook(() => useCodeWrap('terminal'))
        const diff = renderHook(() => useCodeWrap())

        expect(terminal.result.current.codeWrap).toBe(true)
        expect(diff.result.current.codeWrap).toBe(false)
    })

    it('syncs terminal sections without changing diffs and preserves each choice after remounting', () => {
        const command = renderHook(() => useCodeWrap('terminal'))
        const output = renderHook(() => useCodeWrap('terminal'))
        const diff = renderHook(() => useCodeWrap())

        act(() => command.result.current.setCodeWrap(true))
        expect(output.result.current.codeWrap).toBe(true)
        expect(diff.result.current.codeWrap).toBe(false)
        expect(window.localStorage.getItem(terminalKey)).toBe('1')
        expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()

        act(() => diff.result.current.setCodeWrap(true))
        act(() => output.result.current.setCodeWrap(false))
        expect(command.result.current.codeWrap).toBe(false)
        expect(diff.result.current.codeWrap).toBe(true)
        expect(window.localStorage.getItem(terminalKey)).toBeNull()
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe('1')

        command.unmount()
        output.unmount()
        diff.unmount()
        expect(renderHook(() => useCodeWrap('terminal')).result.current.codeWrap).toBe(false)
        expect(renderHook(() => useCodeWrap()).result.current.codeWrap).toBe(true)
    })

    it('applies cross-tab updates only to the matching preference', () => {
        const terminal = renderHook(() => useCodeWrap('terminal'))
        const diff = renderHook(() => useCodeWrap())

        act(() => window.dispatchEvent(new StorageEvent('storage', { key: terminalKey, newValue: '1' })))
        expect(terminal.result.current.codeWrap).toBe(true)
        expect(diff.result.current.codeWrap).toBe(false)

        act(() => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '1' })))
        act(() => window.dispatchEvent(new StorageEvent('storage', { key: terminalKey, newValue: null })))
        expect(terminal.result.current.codeWrap).toBe(false)
        expect(diff.result.current.codeWrap).toBe(true)
    })

    it('switches subscriptions when the preference scope changes', () => {
        window.localStorage.setItem(terminalKey, '1')
        const hook = renderHook(({ scope }: { scope: 'code' | 'terminal' }) => useCodeWrap(scope), {
            initialProps: { scope: 'code' },
        })
        expect(hook.result.current.codeWrap).toBe(false)

        hook.rerender({ scope: 'terminal' })
        expect(hook.result.current.codeWrap).toBe(true)
        act(() => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null })))
        expect(hook.result.current.codeWrap).toBe(true)
    })
})

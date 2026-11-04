import { useCallback, useEffect, useState } from 'react'

type CodeWrapScope = 'code' | 'terminal'

function getCodeWrapStorageKey(scope: CodeWrapScope): string {
    return scope === 'terminal' ? 'hapi-terminal-wrap' : 'hapi-code-wrap'
}

// `storage` events only fire in *other* browsing contexts (tabs/windows),
// never in the document that made the write, so `useCodeWrap()` instances
// in the same tab need an in-memory broadcast.
// Terminal commands/output share their own preference, separate from code/diffs.
const sameTabListeners: Record<CodeWrapScope, Set<(wrap: boolean) => void>> = {
    code: new Set(),
    terminal: new Set(),
}

function broadcastSameTab(scope: CodeWrapScope, wrap: boolean): void {
    for (const listener of sameTabListeners[scope]) {
        listener(wrap)
    }
}

function isBrowser(): boolean {
    return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function safeGetItem(key: string): string | null {
    if (!isBrowser()) {
        return null
    }
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

function safeSetItem(key: string, value: string): void {
    if (!isBrowser()) {
        return
    }
    try {
        localStorage.setItem(key, value)
    } catch {
        // Ignore storage errors
    }
}

function safeRemoveItem(key: string): void {
    if (!isBrowser()) {
        return
    }
    try {
        localStorage.removeItem(key)
    } catch {
        // Ignore storage errors
    }
}

function parseCodeWrap(raw: string | null): boolean {
    return raw === '1'
}

export function getInitialCodeWrap(scope: CodeWrapScope = 'code'): boolean {
    return parseCodeWrap(safeGetItem(getCodeWrapStorageKey(scope)))
}

export function useCodeWrap(scope: CodeWrapScope = 'code'): {
    codeWrap: boolean
    setCodeWrap: (wrap: boolean) => void
} {
    const [codeWrap, setCodeWrapState] = useState<boolean>(() => getInitialCodeWrap(scope))

    useEffect(() => {
        if (!isBrowser()) {
            return
        }

        const listeners = sameTabListeners[scope]
        setCodeWrapState(getInitialCodeWrap(scope))
        const onStorage = (event: StorageEvent) => {
            if (event.key !== getCodeWrapStorageKey(scope)) {
                return
            }
            setCodeWrapState(parseCodeWrap(event.newValue))
        }

        listeners.add(setCodeWrapState)
        window.addEventListener('storage', onStorage)
        return () => {
            listeners.delete(setCodeWrapState)
            window.removeEventListener('storage', onStorage)
        }
    }, [scope])

    const setCodeWrap = useCallback((wrap: boolean) => {
        // Broadcast only: every mounted instance (including this one, which
        // registered its own `setCodeWrapState` as a listener on mount)
        // updates through the same path, so the initiating instance is not
        // double-set. Toggle buttons fire from onClick handlers, which React
        // guarantees run after the mount effect, so this instance's listener
        // is always registered by the time this runs.
        broadcastSameTab(scope, wrap)

        if (wrap) {
            safeSetItem(getCodeWrapStorageKey(scope), '1')
        } else {
            safeRemoveItem(getCodeWrapStorageKey(scope))
        }
    }, [scope])

    return { codeWrap, setCodeWrap }
}

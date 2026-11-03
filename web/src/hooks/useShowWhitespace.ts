import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'hapi-show-whitespace'
const listeners = new Set<(enabled: boolean) => void>()

function readPreference(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
        return false
    }
}

export function useShowWhitespace() {
    const [showWhitespace, setState] = useState(readPreference)
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === STORAGE_KEY || event.key === null) setState(readPreference())
        }
        listeners.add(setState)
        window.addEventListener('storage', onStorage)
        return () => {
            listeners.delete(setState)
            window.removeEventListener('storage', onStorage)
        }
    }, [])
    const setShowWhitespace = useCallback((enabled: boolean) => {
        try {
            localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
        } catch {
            // Keep the control usable when storage is unavailable.
        }
        for (const listener of listeners) listener(enabled)
    }, [])
    return { showWhitespace, setShowWhitespace }
}

import { useSyncExternalStore } from 'react'
import { ApiError, type ApiClient } from '@/api/client'

type Status = 'idle' | 'submitting' | 'submitted' | 'gone'
type Entry = { status: Status; listeners: Set<() => void> }
// Keep receipts across transcript/session remounts, scoped to the authenticated
// API client. A delayed refresh must never make an accepted answer actionable.
const receipts = new WeakMap<ApiClient, Map<string, Entry>>()

function getEntry(api: ApiClient, sessionId: string, requestId: string | undefined): Entry {
    let entries = receipts.get(api)
    if (!entries) { entries = new Map(); receipts.set(api, entries) }
    const key = JSON.stringify([sessionId, requestId])
    let entry = entries.get(key)
    if (!entry) { entry = { status: 'idle', listeners: new Set() }; entries.set(key, entry) }
    return entry
}

function requestIsGone(error: unknown, requestId: string | undefined): boolean {
    if (!(error instanceof ApiError) || !error.body) return false
    try {
        const body = JSON.parse(error.body) as { error?: unknown }
        return (error.status === 404 && body.error === 'Request not found')
            || (error.status === 409 && body.error === `Permission request is no longer active: ${requestId}`)
    } catch { return false }
}

export function useQuestionSubmission(api: ApiClient, sessionId: string, requestId: string | undefined) {
    const entry = getEntry(api, sessionId, requestId)
    const status = useSyncExternalStore(
        listener => { entry.listeners.add(listener); return () => { entry.listeners.delete(listener) } },
        () => entry.status,
        () => entry.status,
    )
    const setStatus = (next: Status) => {
        entry.status = next
        for (const listener of entry.listeners) listener()
    }
    const submit = async (action: () => Promise<void>, onDone: () => void): Promise<Status | null> => {
        if (!requestId || entry.status !== 'idle') return null
        setStatus('submitting')
        let result: Status = 'submitted'
        try {
            await action()
        } catch (error) {
            if (!requestIsGone(error, requestId)) {
                setStatus('idle')
                throw error
            }
            result = 'gone'
        }
        setStatus(result)
        // Refresh is best effort. Failure cannot undo the server's acceptance.
        void Promise.resolve().then(onDone).catch(() => {})
        return result
    }
    return { status, submit }
}

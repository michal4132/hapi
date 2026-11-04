import type { DecryptedMessage } from '@/types/api'

const STORAGE_PREFIX = 'hapi:queued-message-dismissals:'
const fallback = new Map<string, Set<string>>()
const pendingWrites = new Set<string>()

function read(sessionId: string): Set<string> {
    // Reads can still succeed when quota exhaustion prevents writes. Keep the
    // latest local value (including an empty set) until a write succeeds.
    if (pendingWrites.has(sessionId)) return new Set(fallback.get(sessionId))
    try {
        const stored = localStorage.getItem(`${STORAGE_PREFIX}${sessionId}`)
        if (stored === null) return new Set()
        const value: unknown = JSON.parse(stored)
        return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [])
    } catch {
        return new Set(fallback.get(sessionId))
    }
}

function write(sessionId: string, ids: Set<string>): void {
    if (ids.size > 0) fallback.set(sessionId, ids)
    else fallback.delete(sessionId)
    try {
        const key = `${STORAGE_PREFIX}${sessionId}`
        if (ids.size > 0) localStorage.setItem(key, JSON.stringify([...ids]))
        else localStorage.removeItem(key)
        pendingWrites.delete(sessionId)
    } catch {
        // Keep dismissal working in this page when persistent storage is unavailable.
        pendingWrites.add(sessionId)
    }
}

export function forgetQueueDismissals(sessionId: string, localIds: string[]): void {
    if (localIds.length === 0) return
    const ids = read(sessionId)
    let changed = false
    for (const id of localIds) changed = ids.delete(id) || changed
    if (changed) write(sessionId, ids)
}

/** Dismissal is a device preference, separate from the disposable chat cache.
 * Keep the unresolved row for delivery reconciliation; never pretend it was cancelled. */
export function applyQueueDismissals(sessionId: string, messages: DecryptedMessage[]): DecryptedMessage[] {
    if (messages.length === 0) return messages
    const ids = read(sessionId)
    let changed = false
    let restored: DecryptedMessage[] | null = null
    for (const [index, message] of messages.entries()) {
        const id = message.localId ?? message.id
        if (message.invokedAt === null && message.deliveryState === 'indeterminate') {
            if (message.queueDismissed && !ids.has(id)) {
                ids.add(id)
                changed = true
            } else if (!message.queueDismissed && ids.has(id)) {
                restored ??= [...messages]
                restored[index] = { ...message, queueDismissed: true }
            }
        } else {
            // Authoritative consumption or requeue resolves the old dismissal.
            changed = ids.delete(id) || changed
            if (message.queueDismissed) {
                const { queueDismissed: _queueDismissed, ...visible } = message
                restored ??= [...messages]
                restored[index] = visible
            }
        }
    }
    if (changed) write(sessionId, ids)
    return restored ?? messages
}

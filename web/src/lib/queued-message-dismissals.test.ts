import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DecryptedMessage } from '@/types/api'

const sessionId = 'persistent-queue-dismissal'
const storageKey = `hapi:queued-message-dismissals:${sessionId}`
const held: DecryptedMessage = {
    id: 'server-id', localId: 'local-id', seq: 1, createdAt: 1000,
    invokedAt: null, deliveryState: 'indeterminate',
    content: { role: 'user', content: { type: 'text', text: '/personality pragmatic' } },
}

beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
    sessionStorage.clear()
})

afterEach(async () => {
    const store = await import('./message-window-store')
    store.clearMessageWindow(sessionId)
    store.clearMessageWindow('other-session')
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
})

describe('persistent queued-message dismissal', () => {
    it('survives a fresh PWA page without the chat cache and still accepts a late delivery acknowledgement', async () => {
        const firstPage = await import('./message-window-store')
        // This is the held row restored by a busy cancellation of an already-unknown message.
        firstPage.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(['local-id'])
        firstPage.clearMessageWindow(sessionId)
        sessionStorage.clear()
        vi.resetModules()

        const reopened = await import('./message-window-store')
        reopened.ingestIncomingMessages(sessionId, [held])
        expect(reopened.getMessageWindowState(sessionId).messages[0].queueDismissed).toBe(true)
        expect(reopened.getQueuedReconcileCandidateLocalIds(sessionId)).toEqual(['local-id'])

        reopened.markMessagesConsumed(sessionId, ['local-id'], 2000)
        expect(reopened.getMessageWindowState(sessionId).messages[0]).toMatchObject({ invokedAt: 2000, status: 'sent' })
        expect(reopened.getMessageWindowState(sessionId).messages[0].queueDismissed).toBeUndefined()
        expect(localStorage.getItem(storageKey)).toBeNull()
    })

    it.each(['requeued', 'consumed', 'cancelled', 'missing'] as const)('clears the saved dismissal after %s reconciliation', async resolution => {
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        if (resolution === 'requeued') store.markMessagesRequeued(sessionId, ['local-id'])
        if (resolution === 'consumed') store.markMessagesConsumed(sessionId, ['local-id'], 2000)
        if (resolution === 'cancelled') store.removeOptimisticMessage(sessionId, 'server-id')
        if (resolution === 'missing') store.reconcileQueuedLocalIds(sessionId, ['local-id'], [])
        expect(localStorage.getItem(storageKey)).toBeNull()
        expect(store.getMessageWindowState(sessionId).messages.every(message => !message.queueDismissed)).toBe(true)
    })

    it('does not hide a new delivery attempt after retry, even when the message was outside the chat window', async () => {
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        store.clearMessageWindow(sessionId)
        store.markMessagesRequeued(sessionId, ['local-id'])
        store.ingestIncomingMessages(sessionId, [held])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBeUndefined()
    })

    it.each([null, 2000])('does not hide an authoritative resolved row (invokedAt: %s)', async invokedAt => {
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        store.clearMessageWindow(sessionId)
        store.ingestIncomingMessages(sessionId, [{ ...held, deliveryState: undefined, invokedAt }])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBeUndefined()
        expect(localStorage.getItem(storageKey)).toBeNull()
    })

    it('does not hide another message or the same local ID in another session', async () => {
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        store.ingestIncomingMessages(sessionId, [{ ...held, id: 'other-id', localId: 'other-local-id' }])
        store.ingestIncomingMessages('other-session', [held])
        expect(store.getMessageWindowState(sessionId).messages.find(message => message.id === 'other-id')?.queueDismissed).toBeUndefined()
        expect(store.getMessageWindowState('other-session').messages[0].queueDismissed).toBeUndefined()
    })

    it('keeps in-page dismissal working when persistent storage is unavailable', async () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage blocked') })
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked') })
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        store.clearMessageWindow(sessionId)
        store.ingestIncomingMessages(sessionId, [held])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBe(true)
    })

    it('retains dismissals when reads work but writes exceed the storage quota', async () => {
        const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('Storage full', 'QuotaExceededError')
        })
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        expect(localStorage.getItem(storageKey)).toBeNull()
        store.clearMessageWindow(sessionId)
        store.ingestIncomingMessages(sessionId, [held])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBe(true)

        // Once a subsequent write succeeds, other tabs can update storage again.
        write.mockRestore()
        store.appendOptimisticMessage(sessionId, { ...held, id: 'second', localId: 'second', queueDismissed: true })
        expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(['local-id', 'second'])
        localStorage.removeItem(storageKey)
        store.clearMessageWindow(sessionId)
        store.ingestIncomingMessages(sessionId, [held])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBeUndefined()
    })

    it('retains cleared dismissals when removing their stored value fails', async () => {
        const store = await import('./message-window-store')
        store.appendOptimisticMessage(sessionId, { ...held, queueDismissed: true })
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('Storage blocked') })
        store.markMessagesRequeued(sessionId, ['local-id'])
        expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(['local-id'])
        store.clearMessageWindow(sessionId)
        store.ingestIncomingMessages(sessionId, [held])
        expect(store.getMessageWindowState(sessionId).messages[0].queueDismissed).toBeUndefined()
    })
})

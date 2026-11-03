import { createMemoryHistory } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'
import { createScreenHistory } from './screenHistory'

const chat = '/sessions/a'
const files = `${chat}/files?tab=directories&query=readme`
const file = `${chat}/file?path=README.md&tab=directories&query=readme`

function setup(href = '/sessions') {
    const base = createMemoryHistory({ initialEntries: [href] })
    return { base, history: createScreenHistory(base) }
}

describe('screen history', () => {
    it('seeds direct-link parents and supports browser back/forward', () => {
        const { history, base } = setup(file)
        expect(history.location.href).toBe(file)
        expect(history.length).toBe(4)
        base.back()
        expect(history.location.href).toBe(files)
        base.back()
        expect(history.location.href).toBe(chat)
        base.back()
        expect(history.location.href).toBe('/sessions')
        expect(history.canGoBack()).toBe(false)
        base.forward()
        expect(history.location.href).toBe(chat)
    })

    it('replaces sibling sessions, file selections, and searches', () => {
        const { history, base } = setup(chat)
        history.push('/sessions/b')
        history.push('/sessions/b/files')
        history.push('/sessions/b/files?query=one')
        history.push('/sessions/b/files?query=two')
        history.push('/sessions/b/file?path=one&query=two')
        history.push('/sessions/b/file?path=two&query=two')
        expect(history.length).toBe(4)
        base.back()
        expect(history.location.href).toBe('/sessions/b/files?query=two')
        base.back()
        expect(history.location.href).toBe('/sessions/b')
        base.back()
        expect(history.location.href).toBe('/sessions')
    })

    it('rebuilds a different branch without publishing intermediate screens', () => {
        const { history, base } = setup(file)
        const listener = vi.fn()
        history.subscribe(listener)
        history.push('/settings/voice/advanced')
        expect(listener.mock.calls.map(([event]) => event.location.href)).toEqual(['/settings/voice/advanced'])
        base.back()
        expect(history.location.href).toBe('/settings/voice')
        base.back()
        expect(history.location.href).toBe('/settings')
        base.back()
        expect(history.location.href).toBe('/sessions')
    })

    it('makes arrow navigation consume the parent entry so the next gesture continues up', () => {
        const { history, base } = setup(file)
        history.replace(files)
        expect(history.location.href).toBe(files)
        base.back()
        expect(history.location.href).toBe(chat)
        history.replace('/sessions')
        expect(history.canGoBack()).toBe(false)
    })

    it('returns chat-origin files directly to chat', () => {
        const { history } = setup(`${chat}/file?path=image.png&origin=chat`)
        history.back()
        expect(history.location.href).toBe(chat)
        history.back()
        expect(history.location.href).toBe('/sessions')
    })

    it('does not duplicate parents on reload', () => {
        const { history, base } = setup(file)
        const count = history.length
        const restored = createScreenHistory(base)
        expect(restored.length).toBe(count)
        restored.back()
        expect(restored.location.href).toBe(files)
    })

    it('preserves navigation blockers before restructuring the stack', async () => {
        const { history } = setup(file)
        const release = history.block({ blockerFn: () => true, enableBeforeUnload: false })
        history.push('/settings')
        await Promise.resolve()
        expect(history.location.href).toBe(file)
        release()
        history.push('/settings')
        expect(history.location.href).toBe('/settings')
    })
})

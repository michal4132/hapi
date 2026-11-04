import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatScrollPosition } from './chat-scroll-position'

function fixture() {
    const viewport = document.createElement('div')
    const messages = document.createElement('div')
    messages.className = 'happy-thread-messages'
    viewport.append(messages)
    document.body.append(viewport)
    viewport.style.flexDirection = 'column-reverse'
    let height = 2000
    Object.defineProperty(viewport, 'scrollHeight', { get: () => height })
    vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(() => ({ top: 64, bottom: 664 } as DOMRect))
    const row = (id: string, position: number) => {
        const element = document.createElement('div')
        element.id = id
        const state = { position, element }
        vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => ({
            top: 64 + state.position - viewport.scrollTop,
            bottom: 64 + state.position - viewport.scrollTop + 100
        } as DOMRect))
        messages.append(element)
        return state
    }
    const position = new ChatScrollPosition()
    return { viewport, row, position, setHeight: (value: number) => { height = value } }
}

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

describe('chat reading position controller', () => {
    it.each(['scroll-first', 'resize-first'])('keeps native movement with %s delivery', order => {
        const { viewport, row, position } = fixture()
        const anchor = row('anchor', -500)
        viewport.scrollTop = -600
        position.capture(viewport)
        viewport.scrollTop -= 50
        if (order === 'scroll-first') position.reconcile(viewport)
        anchor.position += 300
        position.reconcile(viewport)
        expect(viewport.scrollTop).toBe(-350)
        position.reconcile(viewport) // delayed scroll event from our correction
        expect(viewport.scrollTop).toBe(-350)
    })

    it('captures movement during a slow request at publication time', () => {
        const { viewport, row, position } = fixture()
        row('anchor', -500)
        viewport.scrollTop = -600
        position.capture(viewport)
        viewport.scrollTop = -700 // no scroll callback yet
        const before = position.preparePrepend(viewport)
        // Prepending grows above the content; existing bottom-relative positions stay fixed.
        position.commitPrepend(viewport, before)
        expect(viewport.scrollTop).toBe(-700)
    })

    it('preserves native movement even when the old anchor disappears', () => {
        const { viewport, row, position, setHeight } = fixture()
        const anchor = row('anchor', -500)
        viewport.scrollTop = -600
        const before = position.preparePrepend(viewport)
        anchor.element.remove()
        setHeight(2800)
        viewport.scrollTop = -650
        position.commitPrepend(viewport, before)
        expect(viewport.scrollTop).toBe(-650)
    })

    it('uses a preceding survivor when grouping and trimming remove later candidates', () => {
        const { viewport, row, position } = fixture()
        const preceding = row('preceding', -900)
        const grouped = row('grouped', -500)
        const next = row('next', -300)
        viewport.scrollTop = -550
        const before = position.preparePrepend(viewport)
        grouped.element.remove()
        next.element.remove()
        preceding.position += 60
        position.commitPrepend(viewport, before)
        expect(viewport.scrollTop).toBe(-490)
    })

    it('keeps the same row through repeated prepends, delayed layout and continued scrolling', () => {
        const { viewport, row, position } = fixture()
        const anchor = row('anchor', -500)
        viewport.scrollTop = -600
        position.capture(viewport)
        let expected = -600
        for (let page = 0; page < 30; page++) {
            viewport.scrollTop -= 3
            expected -= 3
            const before = position.preparePrepend(viewport)
            position.commitPrepend(viewport, before)
            expect(viewport.scrollTop).toBe(expected)
            viewport.scrollTop -= 2
            expected -= 2
            anchor.position += 37
            position.reconcile(viewport)
            expected += 37
            expect(viewport.scrollTop).toBe(expected)
            position.reconcile(viewport)
            expect(viewport.scrollTop).toBe(expected)
        }
    })
})

describe('tool disclosure anchoring', () => {
    it('keeps the clicked header fixed on expansion, late layout, and collapse', () => {
        const { viewport, row, position } = fixture()
        row('message', -500)
        const header = row('header', -300)
        viewport.scrollTop = -600
        position.captureElement(viewport, header.element)
        const top = header.element.getBoundingClientRect().top
        header.position -= 400 // bottom-origin content grows upward
        position.reconcile(viewport)
        expect(header.element.getBoundingClientRect().top).toBe(top)
        expect(viewport.scrollTop).toBe(-1000)
        position.reconcile(viewport) // our own scroll event must not undo it
        expect(viewport.scrollTop).toBe(-1000)
        header.position -= 80 // delayed highlighting or streamed output
        position.reconcile(viewport)
        expect(header.element.getBoundingClientRect().top).toBe(top)
        position.captureElement(viewport, header.element)
        header.position += 480
        position.reconcile(viewport)
        expect(header.element.getBoundingClientRect().top).toBe(top)
        expect(viewport.scrollTop).toBe(-600)
    })

    it('does not lock subsequent user scrolling to the disclosure', () => {
        const { viewport, row, position } = fixture()
        row('message', -500)
        const header = row('header', -300)
        viewport.scrollTop = -600
        position.captureElement(viewport, header.element)
        const top = header.element.getBoundingClientRect().top
        header.position -= 400
        viewport.scrollTop -= 50 // user moves before the resize callback
        position.reconcile(viewport)
        expect(header.element.getBoundingClientRect().top).toBe(top + 50)
        expect(viewport.scrollTop).toBe(-1050)
    })

    it('falls back to the message when the clicked control is removed', () => {
        const { viewport, row, position } = fixture()
        const message = row('message', -500)
        const header = row('header', -300)
        viewport.scrollTop = -600
        position.captureElement(viewport, header.element)
        header.element.remove()
        message.position -= 200
        position.reconcile(viewport)
        expect(viewport.scrollTop).toBe(-800)
    })
})

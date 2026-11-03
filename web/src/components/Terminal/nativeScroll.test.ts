import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import { attachNativeTerminalScroll } from './nativeScroll'

describe('native terminal scrollback', () => {
    let cleanup: () => void
    let viewport: HTMLDivElement
    let track: HTMLDivElement
    let screen: HTMLDivElement
    let buffer: { baseY: number; viewportY: number }
    let events: Record<string, () => void>
    let scrollToLine: ReturnType<typeof vi.fn>
    let resize: () => void
    let terminalRows: number
    const dispose = vi.fn()

    beforeEach(() => {
        events = {}
        terminalRows = 20
        buffer = { baseY: 100, viewportY: 100 }
        viewport = document.createElement('div')
        track = document.createElement('div')
        screen = document.createElement('div')
        const rendered = document.createElement('div')
        rendered.className = 'xterm-screen'
        screen.append(rendered)
        vi.spyOn(rendered, 'getBoundingClientRect').mockReturnValue({ height: 400 } as DOMRect)
        Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 400 })
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) { resize = callback }
            observe() {}
            disconnect() {}
        })
        const on = (name: string) => (callback: () => void) => {
            events[name] = callback
            return { dispose }
        }
        scrollToLine = vi.fn((line: number) => {
            buffer.viewportY = line
            events.scroll()
        })
        cleanup = attachNativeTerminalScroll({
            element: screen,
            get rows() { return terminalRows },
            buffer: { active: buffer, onBufferChange: on('buffer') },
            scrollToLine,
            onScroll: on('scroll'),
            onResize: on('resize'),
            onRender: on('render'),
            onWriteParsed: on('write'),
        } as unknown as Terminal, viewport, track, screen)
    })

    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    it('creates native scrollback and follows output at the tail', () => {
        expect(track.style.height).toBe('2400px')
        expect(screen.style.height).toBe('400px')
        expect(viewport.scrollTop).toBe(2000)
        buffer.baseY = buffer.viewportY = 101
        events.write()
        expect(track.style.height).toBe('2420px')
        expect(viewport.scrollTop).toBe(2020)
    })

    it('scrolls the terminal without snapping away fractional native momentum', () => {
        viewport.scrollTop = 805
        viewport.dispatchEvent(new Event('scroll'))
        expect(scrollToLine).toHaveBeenCalledWith(40)
        events.render()
        buffer.baseY++
        events.write()
        expect(viewport.scrollTop).toBe(805)
        expect(buffer.viewportY).toBe(40)
    })

    it('follows xterm input navigation back to the bottom', () => {
        viewport.scrollTop = 800
        viewport.dispatchEvent(new Event('scroll'))
        buffer.viewportY = 100
        events.scroll()
        expect(viewport.scrollTop).toBe(2000)
    })

    it('removes history for an alternate screen and restores it on return', () => {
        buffer.baseY = buffer.viewportY = 0
        events.buffer()
        expect(track.style.height).toBe('400px')
        expect(viewport.scrollTop).toBe(0)
        buffer.baseY = buffer.viewportY = 100
        events.buffer()
        expect(viewport.scrollTop).toBe(2000)
    })

    it('does not shorten history while resized rows wait for their render', () => {
        terminalRows = 40
        events.resize()
        events.scroll()
        expect(track.style.height).toBe('2400px')
        expect(viewport.scrollTop).toBe(2000)
        vi.mocked(screen.querySelector('.xterm-screen')!.getBoundingClientRect).mockReturnValue({ height: 800 } as DOMRect)
        events.render()
        expect(track.style.height).toBe('2400px')
        expect(viewport.scrollTop).toBe(2000)
    })

    it('ignores native clamping before keyboard resize and restores the tail', () => {
        Object.defineProperty(viewport, 'clientHeight', { value: 600 })
        viewport.scrollTop = 1800
        viewport.dispatchEvent(new Event('scroll'))
        expect(scrollToLine).not.toHaveBeenCalled()
        resize()
        buffer.baseY = buffer.viewportY = 90
        events.resize()
        events.render()
        expect(scrollToLine).toHaveBeenCalledWith(90)
        expect(track.style.height).toBe('2400px')
        expect(viewport.scrollTop).toBe(1800)
    })

    it('resizes the renderer to the visible area and removes listeners on exit', () => {
        Object.defineProperty(viewport, 'clientHeight', { value: 200 })
        resize()
        expect(screen.style.height).toBe('200px')
        events.render()
        expect(track.style.height).toBe('2200px')
        cleanup()
        viewport.scrollTop = 0
        viewport.dispatchEvent(new Event('scroll'))
        expect(scrollToLine).toHaveBeenCalledTimes(1)
        expect(screen.style.height).toBe('')
    })
})

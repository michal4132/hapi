import type { Terminal } from '@xterm/xterm'

/** Keep xterm's fixed-size renderer in sync with a native, touch-scrollable history. */
export function attachNativeTerminalScroll(
    terminal: Terminal,
    viewport: HTMLElement,
    track: HTMLElement,
    screen: HTMLElement,
): () => void {
    let cellHeight = 0
    let handlingNativeScroll = false
    let viewportHeight = viewport.clientHeight
    let resizeTarget: number | 'bottom' | null = null

    const sync = () => {
        if (cellHeight <= 0 || resizeTarget !== null) return
        const buffer = terminal.buffer.active
        track.style.height = `${viewport.clientHeight + buffer.baseY * cellHeight}px`
        // Keep fractional native positions during touch/momentum scrolling. Only
        // move the native viewport when xterm itself changes the visible line.
        if (!handlingNativeScroll && Math.round(viewport.scrollTop / cellHeight) !== buffer.viewportY) {
            viewport.scrollTop = buffer.viewportY * cellHeight
        }
    }

    const onRender = () => {
        // A resize changes terminal.rows before the renderer updates its height.
        // Measure only after rendering, otherwise that transient ratio can
        // shorten the native history and drag the terminal away from its tail.
        const height = terminal.element?.querySelector('.xterm-screen')?.getBoundingClientRect().height ?? 0
        if (height > 0 && terminal.rows > 0) cellHeight = height / terminal.rows
        if (resizeTarget !== null) {
            const target = resizeTarget
            resizeTarget = null
            terminal.scrollToLine(target === 'bottom' ? terminal.buffer.active.baseY : Math.min(target, terminal.buffer.active.baseY))
        }
        sync()
    }
    const resize = () => {
        if (viewport.clientHeight !== viewportHeight) {
            const buffer = terminal.buffer.active
            resizeTarget = buffer.viewportY === buffer.baseY ? 'bottom' : buffer.viewportY
            viewportHeight = viewport.clientHeight
        }
        screen.style.height = `${viewportHeight}px`
        sync()
    }
    const onScroll = () => {
        // Native overflow clamps scrollTop as soon as the viewport grows,
        // before xterm resizes. That clamp must not become a user scroll.
        if (cellHeight <= 0 || resizeTarget !== null || viewport.clientHeight !== viewportHeight) return
        const line = Math.min(terminal.buffer.active.baseY, Math.max(0, Math.round(viewport.scrollTop / cellHeight)))
        if (line === terminal.buffer.active.viewportY) return
        handlingNativeScroll = true
        try {
            terminal.scrollToLine(line)
        } finally {
            handlingNativeScroll = false
        }
    }

    viewport.addEventListener('scroll', onScroll, { passive: true })
    const observer = new ResizeObserver(resize)
    observer.observe(viewport)
    const listeners = [
        terminal.onRender(onRender),
        terminal.onScroll(sync),
        terminal.onResize(sync),
        terminal.onWriteParsed(sync),
        terminal.buffer.onBufferChange(sync),
    ]
    resize()
    onRender()

    return () => {
        viewport.removeEventListener('scroll', onScroll)
        observer.disconnect()
        for (const listener of listeners) listener.dispose()
        screen.style.removeProperty('height')
        track.style.removeProperty('height')
    }
}

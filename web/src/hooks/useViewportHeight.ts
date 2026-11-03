import { useEffect } from 'react'
import { isTelegramApp } from '@/hooks/useTelegram'

/**
 * Sets a CSS custom property `--app-viewport-height` on <html> that tracks the
 * visual viewport height. This is a fallback for browsers that do not support
 * the `interactive-widget=resizes-content` viewport meta attribute — on those
 * browsers `100dvh` does NOT shrink when the virtual keyboard opens, so the
 * composer input is hidden behind the keyboard.
 *
 * The hook listens to `window.visualViewport.resize` and writes the viewport
 * height into the CSS variable. The CSS height chain is:
 *   var(--tg-viewport-stable-height, var(--app-viewport-height, 100dvh))
 *
 * Skipped in Telegram Mini Apps (Telegram SDK provides its own height variable).
 */
export function useViewportHeight(): void {
    useEffect(() => {
        // Telegram Mini App has its own viewport management via --tg-viewport-stable-height
        if (isTelegramApp()) return

        const viewport = window.visualViewport
        if (!viewport) return

        const root = document.documentElement
        const standalone = window.matchMedia('(display-mode: standalone)').matches
            || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
        let scrollFrame: number | undefined
        let viewportWidth = viewport.width
        let fullHeight = Math.max(window.innerHeight, viewport.height, root.clientHeight)

        function update() {
            if (!viewport || !Number.isFinite(viewport.height) || viewport.height <= 0) return
            // iOS can shrink innerHeight and visualViewport.height together
            // while CSS viewport units retain the keyboard-closed height.
            // Installed apps must therefore use the measured height even when
            // the two JS values match, including during keyboard transitions.
            const keyboardShrankViewport = window.innerHeight - viewport.height > 1
            if (standalone) {
                // The home-indicator inset remains 34px on iOS even above an
                // open keyboard. It belongs to the closed-screen layout only.
                // Remember the full height because iOS may shrink innerHeight
                // together with the visual viewport. Reset on rotation/width changes.
                if (viewport.width !== viewportWidth) {
                    viewportWidth = viewport.width
                    fullHeight = Math.max(window.innerHeight, viewport.height)
                } else {
                    fullHeight = Math.max(fullHeight, window.innerHeight, viewport.height)
                }
                if (fullHeight - viewport.height > 100) {
                    root.style.setProperty('--app-composer-safe-area-bottom', '0px')
                } else {
                    root.style.removeProperty('--app-composer-safe-area-bottom')
                }
            }
            if (standalone || keyboardShrankViewport) {
                root.style.setProperty('--app-viewport-height', `${viewport.height}px`)
            } else {
                root.style.removeProperty('--app-viewport-height')
            }

            if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
            // Chat and terminal own scrolling inside their content. iOS can additionally
            // pan the document to reveal the focused editor; undo that after
            // resizing the layout, even when both viewport heights are equal.
            // Other standalone pages may legitimately scroll the document.
            const appOwnsScroll = standalone && document.querySelector('.chat-scroll-y, [data-viewport-scroll-owner]') !== null
            if (keyboardShrankViewport || appOwnsScroll) {
                const resetPageScroll = () => {
                    if (window.scrollY > 0 || viewport.offsetTop > 0) {
                        window.scrollTo(0, 0)
                    }
                }
                // Correct an existing native pan in this event, before it can
                // paint a displaced frame. Check again for a later iOS pan.
                resetPageScroll()
                scrollFrame = requestAnimationFrame(() => {
                    scrollFrame = undefined
                    resetPageScroll()
                })
            }
        }

        update()
        viewport.addEventListener('resize', update)
        viewport.addEventListener('scroll', update)
        window.addEventListener('resize', update)

        return () => {
            viewport.removeEventListener('resize', update)
            viewport.removeEventListener('scroll', update)
            window.removeEventListener('resize', update)
            if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
            root.style.removeProperty('--app-viewport-height')
            root.style.removeProperty('--app-composer-safe-area-bottom')
        }
    }, [])
}

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useViewportHeight } from './useViewportHeight'

vi.mock('@/hooks/useTelegram', () => ({ isTelegramApp: () => false }))

function setup(standalone: boolean, height = 812, innerHeight = 812) {
    const viewport = Object.assign(new EventTarget(), { height, width: 402, offsetTop: 0 })
    vi.stubGlobal('visualViewport', viewport)
    vi.stubGlobal('innerHeight', innerHeight)
    vi.stubGlobal('scrollY', 0)
    vi.stubGlobal('matchMedia', () => ({ matches: standalone }))
    return viewport
}
const currentHeight = () => document.documentElement.style.getPropertyValue('--app-viewport-height')
const composerInset = () => document.documentElement.style.getPropertyValue('--app-composer-safe-area-bottom')
const nextFrame = () => act(() => { vi.advanceTimersToNextFrame() })

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.querySelector('[data-test-chat]')?.remove()
    document.documentElement.style.removeProperty('--app-viewport-height')
    document.documentElement.style.removeProperty('--app-composer-safe-area-bottom')
})

describe('useViewportHeight', () => {
    it.each(['chat', 'terminal'])('handles the physical iOS keyboard sequence for %s', (view) => {
        const viewport = setup(true)
        const chat = document.createElement('div')
        if (view === 'chat') chat.className = 'chat-scroll-y'
        else chat.dataset.viewportScrollOwner = 'terminal'
        chat.dataset.testChat = ''
        document.body.append(chat)
        const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {
            vi.stubGlobal('scrollY', 0)
            viewport.offsetTop = 0
        })
        const { unmount } = renderHook(useViewportHeight)
        expect(currentHeight()).toBe('812px')
        expect(composerInset()).toBe('')
        act(() => {
            vi.stubGlobal('innerHeight', 416)
            vi.stubGlobal('scrollY', 396)
            viewport.height = 416
            viewport.offsetTop = 396
            viewport.dispatchEvent(new Event('resize'))
            viewport.dispatchEvent(new Event('scroll'))
        })
        expect(currentHeight()).toBe('416px')
        expect(composerInset()).toBe('0px')
        expect(scrollTo).toHaveBeenCalledTimes(1)
        nextFrame()
        expect(scrollTo).toHaveBeenCalledTimes(1)
        expect(scrollTo).toHaveBeenCalledWith(0, 0)
        act(() => {
            vi.stubGlobal('innerHeight', 812)
            viewport.dispatchEvent(new Event('scroll'))
        })
        expect(currentHeight()).toBe('416px')
        expect(composerInset()).toBe('0px')
        act(() => {
            viewport.height = 812
            viewport.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('812px')
        expect(composerInset()).toBe('')
        unmount()
        expect(currentHeight()).toBe('')
        nextFrame()
        expect(scrollTo).toHaveBeenCalledTimes(1)
    })

    it('does not confuse a landscape viewport with an open keyboard', () => {
        const viewport = setup(true)
        const { unmount } = renderHook(useViewportHeight)
        act(() => {
            viewport.width = 812
            viewport.height = 402
            vi.stubGlobal('innerHeight', 402)
            viewport.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('402px')
        expect(composerInset()).toBe('')
        unmount()
    })

    it('does not reset ordinary standalone page scrolling', () => {
        setup(true)
        vi.stubGlobal('scrollY', 100)
        const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
        const { unmount } = renderHook(useViewportHeight)
        nextFrame()
        expect(scrollTo).not.toHaveBeenCalled()
        unmount()
    })

    it('keeps browser tabs on CSS units except while the keyboard reduces the viewport', () => {
        const viewport = setup(false, 799.5, 800)
        const { unmount } = renderHook(useViewportHeight)
        expect(currentHeight()).toBe('')
        act(() => {
            viewport.height = 400
            viewport.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('400px')
        act(() => {
            viewport.height = 800
            viewport.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('')
        unmount()
    })

    it('ignores transient zero heights and removes listeners on unmount', () => {
        const viewport = setup(true)
        const { unmount } = renderHook(useViewportHeight)
        act(() => {
            viewport.height = 0
            viewport.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('812px')
        expect(composerInset()).toBe('')
        unmount()
        act(() => {
            viewport.height = 416
            viewport.dispatchEvent(new Event('resize'))
            window.dispatchEvent(new Event('resize'))
        })
        expect(currentHeight()).toBe('')
    })
})

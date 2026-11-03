/** The transcript grows upward from a stable bottom origin. DOM order stays chronological. */
export function hasBottomScrollOrigin(viewport: HTMLElement): boolean {
    return getComputedStyle(viewport).flexDirection === 'column-reverse'
}

/** Distance from the oldest edge; native bottom-origin offsets are negative. */
export function getChatScrollTop(viewport: HTMLElement): number {
    return viewport.scrollTop + (hasBottomScrollOrigin(viewport)
        ? Math.max(0, viewport.scrollHeight - viewport.clientHeight)
        : 0)
}

export function getChatDistanceFromBottom(viewport: HTMLElement): number {
    return hasBottomScrollOrigin(viewport)
        ? -viewport.scrollTop
        : viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop
}

export function scrollChatToTopOffset(viewport: HTMLElement, top: number, behavior: ScrollBehavior = 'instant'): void {
    const extent = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    const clamped = Math.max(0, Math.min(top, extent))
    viewport.scrollTo({ top: clamped - (hasBottomScrollOrigin(viewport) ? extent : 0), behavior })
}

export function scrollChatToBottom(viewport: HTMLElement, behavior: ScrollBehavior = 'instant'): void {
    viewport.scrollTo({ top: hasBottomScrollOrigin(viewport) ? 0 : viewport.scrollHeight, behavior })
}

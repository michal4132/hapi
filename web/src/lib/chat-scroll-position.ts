export type ScrollAnchor = {
    id: string
    topOffset: number
    /** A user-selected disclosure can anchor within a tall message row. */
    element?: HTMLElement
    fallbacks?: Array<{ id: string; topOffset: number }>
}

export type ScrollSnapshot = {
    anchor: ScrollAnchor | null
    scrollTop: number
}

const ROW_SELECTOR = '.happy-thread-messages > [id]'

export function captureScrollAnchor(viewport: HTMLElement): ScrollAnchor | null {
    const bounds = viewport.getBoundingClientRect()
    const rows = Array.from(viewport.querySelectorAll<HTMLElement>(ROW_SELECTOR))
    const positions = rows.map(row => ({ id: row.id, rect: row.getBoundingClientRect() }))
    const index = positions.findIndex(({ rect }) => rect.bottom > bounds.top && rect.top < bounds.bottom)
    if (index < 0) return null
    const first = positions[index]
    // Grouping can replace the visible row; window trimming can remove either
    // end. Prefer the next surviving row, then the nearest preceding one.
    const fallbacks = [...positions.slice(index + 1), ...positions.slice(0, index).reverse()]
        .map(({ id, rect }) => ({ id, topOffset: rect.top - bounds.top }))
    return {
        id: first.id,
        topOffset: first.rect.top - bounds.top,
        ...(fallbacks.length ? { fallbacks } : {})
    }
}

export function restoreScrollAnchor(viewport: HTMLElement, anchor: ScrollAnchor): boolean {
    const bounds = viewport.getBoundingClientRect()
    for (const candidate of [anchor, ...(anchor.fallbacks ?? [])]) {
        const row = candidate === anchor && anchor.element?.isConnected
            ? anchor.element
            : viewport.ownerDocument.getElementById(candidate.id)
        if (!row || !viewport.contains(row)) continue
        const correction = row.getBoundingClientRect().top - bounds.top - candidate.topOffset
        if (Math.abs(correction) >= 0.5) viewport.scrollTop += correction
        return true
    }
    return false
}

/** Owns reading-position geometry, independently of fetch and React timing. */
export class ChatScrollPosition {
    private current: ScrollSnapshot | null = null

    reset(): void { this.current = null }

    capture(viewport: HTMLElement): ScrollSnapshot {
        this.current = {
            anchor: captureScrollAnchor(viewport),
            scrollTop: viewport.scrollTop
        }
        return this.current
    }

    captureElement(viewport: HTMLElement, element: HTMLElement): void {
        const snapshot = this.capture(viewport)
        this.current = {
            scrollTop: viewport.scrollTop,
            anchor: {
                id: element.id,
                element,
                topOffset: element.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
                fallbacks: snapshot.anchor ? [snapshot.anchor, ...(snapshot.anchor.fallbacks ?? [])] : [],
            },
        }
    }

    reconcile(viewport: HTMLElement): void {
        const previous = this.current
        if (!previous?.anchor) {
            this.capture(viewport)
            return
        }
        // Read the actual offset, not the last delivered scroll event. Native
        // touch momentum may move it before ResizeObserver or React commits.
        const movement = viewport.scrollTop - previous.scrollTop
        const anchor: ScrollAnchor = {
            id: previous.anchor.id,
            element: previous.anchor.element,
            topOffset: previous.anchor.topOffset - movement,
            fallbacks: previous.anchor.fallbacks?.map(candidate => ({
                id: candidate.id,
                topOffset: candidate.topOffset - movement
            }))
        }
        const restored = restoreScrollAnchor(viewport, anchor)
        this.current = { anchor, scrollTop: viewport.scrollTop }
        // Re-anchor after actual reading movement, but never adopt a new row
        // just because our own correction emitted a scroll event.
        if (movement !== 0 || !restored) this.capture(viewport)
    }

    preparePrepend(viewport: HTMLElement): ScrollSnapshot {
        this.reconcile(viewport)
        return this.capture(viewport)
    }

    commitPrepend(viewport: HTMLElement, before: ScrollSnapshot): void {
        // The bottom-origin layout keeps existing rows stationary on prepend.
        // Preserve native movement since publication; only regrouping or other
        // layout changes need an anchor correction.
        this.current = before
        this.reconcile(viewport)
    }
}

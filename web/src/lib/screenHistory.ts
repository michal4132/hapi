import type { HistoryLocation, RouterHistory } from '@tanstack/react-router'
import { getScreenChain } from './screenNavigation'

type Notification = Parameters<Parameters<RouterHistory['subscribe']>[0]>[0]
type Blocker = Parameters<RouterHistory['block']>[0]
type Navigation = { href: string; state?: Record<string, unknown>; action: 'PUSH' | 'REPLACE' }
const CHAIN_KEY = 'hapiScreenChain'

function savedChain(location: HistoryLocation): string[] | null {
    const value = (location.state as unknown as Record<string, unknown>)[CHAIN_KEY]
    return Array.isArray(value) && value.length > 0 && value.length <= 12
        && value.every(item => typeof item === 'string' && item.startsWith('/'))
        && value.at(-1) === location.href ? value : null
}

/** Keep actual browser entries as screen parents so native Back needs no gesture
 * interception. Siblings/search edits replace; deeper screens push; parents pop.
 * Intermediate entries are never published to the router. */
export function createScreenHistory(base: RouterHistory): RouterHistory {
    const subscribers: RouterHistory['subscribers'] = new Set()
    const blockers = new Map<Blocker, () => void>()
    let writing = false
    let pending: (() => void) | null = null
    let queued: Navigation | null = null
    let disposed = false

    function writeChain(chain: string[], pivot: number, state?: Record<string, unknown>) {
        writing = true
        try {
            for (let index = pivot; index < chain.length; index++) {
                const entryState = {
                    ...(index === chain.length - 1 ? state : {}),
                    [CHAIN_KEY]: chain.slice(0, index + 1),
                }
                const write = index === pivot ? base.replace : base.push
                write(chain[index], entryState, { ignoreBlocker: true })
                // Browser history batches writes; each parent must be a real entry.
                base.flush()
            }
        } finally {
            writing = false
        }
    }

    // Seed parents for a direct link, once. Reloads retain the existing stack.
    if (!savedChain(base.location)) {
        writeChain(getScreenChain(base.location.href), 0, { ...base.location.state })
    }
    let location = base.location
    const publish = (action: Notification['action']) => {
        location = base.location
        for (const subscriber of subscribers) subscriber({ location, action })
    }

    function apply(navigation: Navigation) {
        if (disposed) return
        if (pending) { queued = navigation; return }
        const chain = getScreenChain(navigation.href)
        const previous = savedChain(base.location) ?? [base.location.href]
        let common = 0
        while (common < Math.min(chain.length, previous.length) && chain[common] === previous[common]) common++
        const pivot = Math.min(common, chain.length - 1, previous.length - 1)
        const distance = previous.length - 1 - pivot
        const finish = () => {
            pending = null
            writeChain(chain, pivot, navigation.state)
            if (queued) {
                const next = queued
                queued = null
                apply(next)
            } else {
                publish({ type: navigation.action })
            }
        }
        if (distance > 0) {
            pending = finish
            base.flush()
            base.go(-distance)
        } else {
            finish()
        }
    }

    const unsubscribe = base.subscribe(({ action }) => {
        if (disposed || writing) return
        if (pending) { pending(); return }
        publish(action)
    })

    async function navigate(navigation: Navigation, ignoreBlocker?: boolean) {
        if (!ignoreBlocker) {
            const url = new URL(navigation.href, 'http://hapi.local')
            const nextLocation: HistoryLocation = {
                href: navigation.href, pathname: url.pathname, search: url.search, hash: url.hash,
                state: { ...navigation.state, __TSR_index: location.state.__TSR_index },
            }
            for (const blocker of blockers.keys()) {
                if (await blocker.blockerFn({ currentLocation: location, nextLocation, action: navigation.action })) return
            }
        }
        apply(navigation)
    }

    return {
        ...base,
        get location() { return location },
        get length() { return base.length },
        subscribers,
        subscribe(callback) { subscribers.add(callback); return () => { subscribers.delete(callback) } },
        push(href, state, options) { void navigate({ href, state, action: 'PUSH' }, options?.ignoreBlocker) },
        replace(href, state, options) { void navigate({ href, state, action: 'REPLACE' }, options?.ignoreBlocker) },
        block(blocker) {
            const release = base.block({
                ...blocker,
                // Relocating a breadcrumb is part of an already approved navigation.
                blockerFn: args => pending || writing ? false : blocker.blockerFn(args),
            })
            blockers.set(blocker, release)
            return () => { blockers.delete(blocker); release() }
        },
        destroy() {
            disposed = true
            pending = null
            queued = null
            unsubscribe()
            for (const release of blockers.values()) release()
            blockers.clear()
            subscribers.clear()
            base.destroy()
        },
    }
}

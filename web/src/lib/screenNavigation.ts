export function getSettingsBackTarget(pathname: string): string | null {
    if (pathname === '/settings') return '/sessions'
    if (pathname === '/settings/voice/advanced' || pathname === '/settings/voice/voices') return '/settings/voice'
    if (pathname.startsWith('/settings/')) return '/settings'
    return null
}

export function getSessionFilesBackSearch(search: unknown): {
    tab?: 'directories'
    query?: string
} {
    if (!search || typeof search !== 'object') return {}

    const currentSearch = search as { tab?: unknown; query?: unknown }
    return {
        ...(currentSearch.tab === 'directories' ? { tab: 'directories' as const } : {}),
        ...(typeof currentSearch.query === 'string' && currentSearch.query.length > 0
            ? { query: currentSearch.query }
            : {}),
    }
}

export function getScreenBackTarget(pathname: string, search: unknown = {}): { to: string; search?: ReturnType<typeof getSessionFilesBackSearch> } | null {
    const settings = getSettingsBackTarget(pathname)
    if (settings) return { to: settings }
    if (/^\/sessions\/[^/]+\/file$/.test(pathname)) {
        const origin = search && typeof search === 'object' && 'origin' in search ? search.origin : undefined
        return origin === 'chat'
            ? { to: pathname.replace(/\/file$/, '') }
            : { to: pathname.replace(/\/file$/, '/files'), search: getSessionFilesBackSearch(search) }
    }
    if (pathname.startsWith('/sessions/')) return { to: pathname.replace(/\/[^/]+$/, '') || '/sessions' }
    return pathname === '/sessions' ? null : { to: '/sessions' }
}

/** Root-to-leaf screens. Query edits and sibling visits are not extra screens. */
export function getScreenChain(href: string): string[] {
    const url = new URL(href, 'http://hapi.local')
    if (!/^\/(sessions|settings)(\/|$)/.test(url.pathname) && url.pathname !== '/browse') return [href]
    const chain = [href]
    let current = url
    while (true) {
        const parent = getScreenBackTarget(current.pathname, Object.fromEntries(current.searchParams))
        if (!parent) return chain
        const query = new URLSearchParams(parent.search).toString()
        const path = parent.to + (query ? `?${query}` : '')
        chain.unshift(path)
        current = new URL(path, url)
    }
}

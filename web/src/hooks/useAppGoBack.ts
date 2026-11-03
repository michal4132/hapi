import { useCallback } from 'react'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { PRESERVE_SESSION_SIDEBAR_SCROLL } from '@/lib/sessionNavigation'
import { getScreenBackTarget } from '@/lib/screenNavigation'

export { getSettingsBackTarget, getSessionFilesBackSearch } from '@/lib/screenNavigation'

export function useAppGoBack(): () => void {
    const navigate = useNavigate()
    const pathname = useLocation({ select: (location) => location.pathname })
    const search = useLocation({ select: (location) => location.search })
    return useCallback(() => {
        const target = getScreenBackTarget(pathname, search)
        if (target) void navigate({
            ...target,
            replace: true,
            ...(!pathname.startsWith('/settings') ? PRESERVE_SESSION_SIDEBAR_SCROLL : {}),
        })
    }, [navigate, pathname, search])
}

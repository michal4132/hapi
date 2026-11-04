import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ToolDisclosureIcon } from './ToolDisclosureIcon'

export function ToolCardListItem({
    header, actions, open, onToggle, label, children, className, ...props
}: Omit<ComponentPropsWithoutRef<'div'>, 'onToggle'> & {
    header: ReactNode
    actions?: ReactNode
    open: boolean
    onToggle: () => void
    label?: string
}) {
    const contentId = useId()
    return (
        <div {...props} className={cn('min-w-0 border-t border-[var(--app-border)]', className)}>
            <div className="flex min-w-0 items-center hover:bg-[var(--app-subtle-bg)]">
                <button type="button" aria-label={label} aria-expanded={open} aria-controls={contentId}
                    onClick={onToggle}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-xs leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--app-link)]">
                    {header}
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[var(--app-hint)]">
                        <ToolDisclosureIcon open={open} />
                    </span>
                </button>
                {actions}
            </div>
            <div id={contentId} hidden={!open} className="min-w-0">
                {open ? children : null}
            </div>
        </div>
    )
}

import { CardDescription, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function ToolCardLabel({ title, subtitle, titleClassName, subtitleClassName }: {
    title: string
    subtitle?: string | null
    titleClassName?: string
    subtitleClassName?: string
}) {
    return <div className="flex min-w-0 flex-1 items-center gap-2">
        <CardTitle className={cn('min-w-0 truncate text-sm font-medium text-[var(--app-fg)]',
            titleClassName, 'leading-5', subtitle && 'max-w-[60%] shrink-0')} title={title}>
            {title}
        </CardTitle>
        {subtitle ? <CardDescription className={cn('min-w-0 flex-1 truncate font-mono text-[10px] text-[var(--app-tool-card-subtitle)]',
            subtitleClassName)} title={subtitle}>
            {subtitle}
        </CardDescription> : null}
    </div>
}

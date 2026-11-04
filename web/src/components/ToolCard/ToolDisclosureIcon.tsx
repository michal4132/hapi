import { cn } from '@/lib/utils'

export function ToolDisclosureIcon({ open }: { open: boolean }) {
    return (
        <svg className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-90')}
            viewBox="0 0 16 16" fill="none" aria-hidden="true" data-state={open ? 'open' : 'closed'}>
            <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

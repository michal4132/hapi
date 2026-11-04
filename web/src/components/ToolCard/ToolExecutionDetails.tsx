import type { ReactNode } from 'react'
import { ChatCardDetails } from '@/components/AssistantChat/cardExpansion'
import { useTranslation } from '@/lib/use-translation'

/** Keep the native disclosure on the same icon/text columns as the tool header. */
export function ToolExecutionDetails({ children }: { children: ReactNode }) {
    const { t } = useTranslation()
    return <ChatCardDetails className="border-t border-[var(--app-border)] px-3 py-1.5 text-[10px] text-[var(--app-hint)]"
        summaryClassName="group/execution flex min-h-5 cursor-pointer list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden"
        title={<>
            <svg className="h-3 w-3 shrink-0 transition-transform group-aria-expanded/execution:rotate-90"
                viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="min-w-0">{t('tool.executionDetails')}</span>
        </>}>
        {children}
    </ChatCardDetails>
}

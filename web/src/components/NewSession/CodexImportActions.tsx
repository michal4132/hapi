import { SESSION_LABEL_CLASS_NAME } from './formStyles'
import type { CodexLocalSessionSummary } from '@/types/api'
import { useTranslation } from '@/lib/use-translation'

export function CodexImportActions(props: {
    selectedSession: CodexLocalSessionSummary | null
    isLoading: boolean
    isDisabled: boolean
    error: string | null
    onChooseHistory: () => void
    onClear: () => void
}) {
    const { t } = useTranslation()

    return (
        <div className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                    <div className={SESSION_LABEL_CLASS_NAME}>{t('codexSync.newSessionInline.title')}</div>
                    <div className="text-xs leading-relaxed text-[var(--app-hint)]">
                        {props.selectedSession ? props.selectedSession.title : t('codexSync.newSessionInline.description')}
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {props.selectedSession ? (
                        <button type="button" className="text-xs text-[var(--app-link)]" onClick={props.onClear} disabled={props.isDisabled}>
                            {t('codexSync.newSessionInline.clear')}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className="min-h-10 rounded-lg border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-3 py-2 text-sm text-[var(--app-fg)] hover:bg-[var(--app-secondary-bg)] disabled:opacity-50"
                        onClick={props.onChooseHistory}
                        disabled={props.isDisabled || props.isLoading}
                    >
                        {props.isLoading ? t('codexSync.confirm.loading') : t('codexSync.newSessionInline.choose')}
                    </button>
                </div>
            </div>
            {props.error ? <div className="text-xs text-red-600">{props.error}</div> : null}
        </div>
    )
}

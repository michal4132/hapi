import { useMemo } from 'react'
import type { ToolViewProps } from '@/components/ToolCard/views/_all'
import { isObject } from '@hapi/protocol'
import { UnifiedDiff } from '@/components/SessionFiles/UnifiedDiff'
import { WrapIcon } from '@/components/icons'
import { useCodeWrap } from '@/hooks/useCodeWrap'
import { unifiedDiffCounts } from '@/lib/unified-diff'
import { useTranslation } from '@/lib/use-translation'

export function CodexDiffView(props: ToolViewProps) {
    const { t } = useTranslation()
    const { codeWrap, setCodeWrap } = useCodeWrap()
    const input = props.block.tool.input
    const diff = isObject(input) && typeof input.unified_diff === 'string' ? input.unified_diff : null
    const counts = useMemo(() => unifiedDiffCounts(diff ?? ''), [diff])
    if (diff === null) return null

    return (
        <div className="min-w-0 overflow-hidden rounded-lg bg-[var(--app-code-bg)]">
            <div className="flex items-center gap-3 bg-[var(--app-code-header-bg)] px-3 py-2">
                <span className="min-w-0 flex-1 text-xs text-[var(--app-code-header-fg)]">{t('diff.title')}</span>
                <span className="font-mono text-xs text-[var(--app-diff-added-text)]">+{counts.added}</span>
                <span className="font-mono text-xs text-[var(--app-diff-removed-text)]">−{counts.removed}</span>
                <button type="button" data-tool-resize data-hapi-code-wrap-toggle="true"
                    data-hapi-wrap-enable-label={t('code.wrap.enable')}
                    data-hapi-wrap-disable-label={t('code.wrap.disable')}
                    data-hapi-share-export-exclude="true"
                    aria-pressed={codeWrap}
                    aria-label={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    title={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    onClick={() => setCodeWrap(!codeWrap)}
                    className="shrink-0 rounded p-1 text-[var(--app-hint)] hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]">
                    <WrapIcon className="h-4 w-4" />
                </button>
            </div>
            <UnifiedDiff diff={diff} wrap={codeWrap} showFileHeaders />
        </div>
    )
}

import { useMemo } from 'react'
import { useChatCardExpansion } from '@/components/AssistantChat/cardExpansion'
import type { ToolViewProps } from '@/components/ToolCard/views/_all'
import { UnifiedDiff } from '@/components/SessionFiles/UnifiedDiff'
import { ToolCardListItem } from '../ToolCardListItem'
import { FileDiffIcon } from '../icons'
import { codexPatchFiles, type CodexPatchFile } from '../codexPatch'
import { CopyIcon, CheckIcon, WrapIcon } from '@/components/icons'
import { useCodeWrap } from '@/hooks/useCodeWrap'
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard'
import { useTranslation } from '@/lib/use-translation'
import { unifiedDiffCounts } from '@/lib/unified-diff'
import { basename, resolveDisplayPath } from '@/utils/path'

function PatchFile(props: { change: CodexPatchFile; disclosureId: string; metadata: ToolViewProps['metadata'] }) {
    const { change, metadata } = props
    const { t } = useTranslation()
    const [open, setOpen] = useChatCardExpansion(props.disclosureId)
    const { codeWrap, setCodeWrap } = useCodeWrap()
    const { copied, copy } = useCopyToClipboard()
    const display = resolveDisplayPath(change.path, metadata)
    const destination = change.movePath ? resolveDisplayPath(change.movePath, metadata) : null
    const label = destination ? `${display} → ${destination}` : display
    const counts = useMemo(() => change.diff === null ? null : unifiedDiffCounts(change.diff), [change.diff])
    return (
        <ToolCardListItem data-patch-file={change.path} label={label} open={open} onToggle={() => setOpen(value => !value)}
            header={<>
                <span className="flex h-5 w-3 shrink-0 items-center justify-center text-[var(--app-hint)]">
                    <FileDiffIcon className="h-3 w-3" />
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs leading-5" title={label}>
                    {destination ? `${basename(display)} → ${basename(destination)}` : basename(display)}
                </span>
                {counts && (counts.added > 0 || counts.removed > 0) ? <span className="flex shrink-0 gap-1.5 font-mono text-xs leading-5">
                    <span className="text-emerald-600 dark:text-emerald-400">+{counts.added}</span>
                    <span className="text-red-600 dark:text-red-400">−{counts.removed}</span>
                </span> : null}
            </>}
            actions={open && change.diff ? <div className="flex shrink-0 gap-0.5 pr-3 text-[var(--app-hint)]">
                <button type="button" data-tool-resize aria-pressed={codeWrap}
                    title={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    aria-label={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    onClick={() => setCodeWrap(!codeWrap)}
                    className="rounded p-1 hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]">
                    <WrapIcon className="h-3.5 w-3.5" />
                </button>
                <button type="button" title={t(copied ? 'message.copied' : 'code.copy')}
                    aria-label={t(copied ? 'message.copied' : 'code.copy')}
                    onClick={() => { if (change.diff !== null) void copy(change.diff) }}
                    className="rounded p-1 hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]">
                    {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
                </button>
            </div> : null}>
            <div className="min-w-0 border-t border-[var(--app-border)]">
                {change.diff ? <UnifiedDiff diff={change.diff} wrap={codeWrap} /> : (
                    <div className="px-3 py-2 text-xs text-[var(--app-hint)]">
                        {t(change.diff === null ? 'tool.patch.diffUnavailable' : 'file.page.noChanges')}
                    </div>
                )}
            </div>
        </ToolCardListItem>
    )
}

export function CodexPatchView(props: ToolViewProps) {
    const changes = useMemo(() => codexPatchFiles(props.block.tool.input), [props.block.tool.input])
    if (changes.length === 0) return null
    const occurrences = new Map<string, number>()
    return <div className="min-w-0">
        {changes.map(change => {
            const occurrence = occurrences.get(change.path) ?? 0
            occurrences.set(change.path, occurrence + 1)
            const id = `file:${occurrence}:${change.path}`
            return <PatchFile key={id} disclosureId={id} change={change} metadata={props.metadata} />
        })}
    </div>
}

import { getToolTimingDetails, getToolGroupTiming, type ToolTiming } from './toolTiming'
import { useToolClock } from './useToolClock'
import { commandPreview } from './commandPreview'
import { terminalOutput } from './toolResultData'
import { ToolDisclosureIcon } from './ToolDisclosureIcon'
import { ToolExecutionDetails } from './ToolExecutionDetails'
import { ToolCardLabel } from './ToolCardLabel'
import { ToolCardListItem } from './ToolCardListItem'
import { useEffect, useMemo, useRef, useState, useId, type ReactNode } from 'react'
import type { ToolGroupBlock } from '@/chat/toolGroups'
import type { ToolCallBlock } from '@/chat/types'
import { getCodexCommandActions, type CodexCommandAction } from '@/chat/codexCommandPresentation'
import type { SessionMetadataSummary } from '@/types/api'
import { useHappyChatContext } from '@/components/AssistantChat/context'
import { ChatCardExpansionProvider, useChatCardExpansion } from '@/components/AssistantChat/cardExpansion'
import { isTerminalToolBlock, ToolExpandedContent, ToolStatusIcon, ToolTimingDetails, toolStatusColorClass } from '@/components/ToolCard/ToolCard'
import { getToolPresentation } from '@/components/ToolCard/knownTools'
import { formatGroupedHeaderTitle, safeGroupedLabelValue } from '@/components/ToolCard/groupedPresentation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { useTranslation } from '@/lib/use-translation'
import { formatDuration } from '@/chat/presentation'

function SummaryBadge(props: { className: string; text: string }) {
    return (
        <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium', props.className)}>
            {props.text}
        </span>
    )
}

function RowStatusBadge(props: { block: ToolCallBlock }) {
    const { t } = useTranslation()
    if (props.block.tool.state === 'error') {
        return <SummaryBadge className="bg-red-500/10 text-red-600" text={t('toolGroup.rowStatus.error')} />
    }
    if (props.block.tool.state === 'running') {
        return <SummaryBadge className="bg-sky-500/10 text-sky-600" text={t('toolGroup.rowStatus.running')} />
    }
    if (props.block.tool.state === 'pending') {
        return <SummaryBadge className="bg-amber-500/10 text-amber-700" text={t('toolGroup.rowStatus.pending')} />
    }
    return null
}

function formatActionSummary(block: ToolGroupBlock, t: (key: string, params?: Record<string, string | number>) => string): string | null {
    const parts: string[] = []
    const { countsByKind } = block.summary

    if (countsByKind.mutation > 0) {
        parts.push(t('toolGroup.summary.mutation', { n: countsByKind.mutation }))
    }
    if (countsByKind.read > 0) {
        parts.push(t('toolGroup.summary.read', { n: countsByKind.read }))
    }
    if (countsByKind.command > 0) {
        parts.push(t('toolGroup.summary.command', { n: countsByKind.command }))
    }
    if (countsByKind.search > 0) {
        parts.push(t('toolGroup.summary.search', { n: countsByKind.search }))
    }
    if (countsByKind.web > 0) {
        parts.push(t('toolGroup.summary.web', { n: countsByKind.web }))
    }
    if (countsByKind.other > 0 && parts.length > 0) {
        parts.push(t('toolGroup.summary.other', { n: countsByKind.other }))
    }

    return parts.length > 0 ? parts.join(' · ') : null
}

function RowLabel(props: { block: ToolCallBlock; metadata: SessionMetadataSummary | null }) {
    const { t } = useTranslation()
    const presentation = useMemo(() => getToolPresentation({
        toolName: props.block.tool.name,
        input: props.block.tool.input,
        result: props.block.tool.result,
        description: props.block.tool.nativeTitle ?? props.block.tool.description,
        metadata: props.metadata
    }, t), [props.block, props.metadata, t])

    const command = isTerminalToolBlock(props.block) ? commandPreview(props.block.tool.input) : null
    return (
        <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--app-tool-card-accent)] leading-none">
                {presentation.icon}
            </div>
            <ToolCardLabel title={command || presentation.title} subtitle={command ? null : presentation.subtitle}
                subtitleClassName="text-xs" />
        </div>
    )
}

function basename(value: string): string {
    return value.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? value
}

function codexActionLabel(
    action: CodexCommandAction,
    t: (key: string, params?: Record<string, string | number>) => string
): { title: string; detail: string | null } {
    if (action.type === 'read') {
        const detail = safeGroupedLabelValue(action.name) ?? safeGroupedLabelValue(action.path)
        return { title: t('toolGroup.codex.read'), detail: detail ? basename(detail) : null }
    }
    if (action.type === 'listFiles') {
        return { title: t('toolGroup.codex.list'), detail: safeGroupedLabelValue(action.path) }
    }
    if (action.type === 'search') {
        const query = safeGroupedLabelValue(action.query)
        const path = safeGroupedLabelValue(action.path)
        return {
            title: t('toolGroup.codex.search'),
            detail: query && path
                ? t('toolGroup.codex.searchIn', { query, path })
                : query ?? path
        }
    }
    return { title: t('toolGroup.friendly.genericCommand'), detail: null }
}

type GroupRowProps = { tool: ToolCallBlock; metadata: SessionMetadataSummary | null; timing: ToolTiming }

function ExpandableGroupRow(props: GroupRowProps & {
    id: string
    exploration?: boolean
    header: ReactNode
}) {
    const [open, setOpen] = useChatCardExpansion(props.id)
    const exitCode = isTerminalToolBlock(props.tool) ? terminalOutput(props.tool.tool.result).exitCode : null
    return <ToolCardListItem data-exploration-row={props.exploration || undefined} data-group-tool-row={!props.exploration || undefined}
        open={open} onToggle={() => setOpen(value => !value)} header={<>
            <span className={cn('flex h-5 w-3 shrink-0 items-center justify-center', toolStatusColorClass(props.tool.tool.state))}>
                <ToolStatusIcon state={props.tool.tool.state} />
            </span>
            {props.header}
            {exitCode != null && exitCode !== 0 ? <span className="inline-flex h-5 shrink-0 items-center text-[10px] text-red-600">exit {exitCode}</span> : null}
        </>}>
        <ToolExpandedContent block={props.tool} metadata={props.metadata} timing={props.timing} />
    </ToolCardListItem>
}

function CodexExplorationRow(props: GroupRowProps & { action: CodexCommandAction; index: number }) {
    const { t } = useTranslation()
    const label = codexActionLabel(props.action, t)
    return <ExpandableGroupRow {...props} id={`action:${props.tool.id}:${props.index}`} exploration header={<>
        <span className="shrink-0 text-xs font-medium text-[var(--app-fg)]">{label.title}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--app-tool-card-subtitle)]" title={label.detail ?? undefined}>
            {label.detail}
        </span>
    </>} />
}

function GroupToolRow(props: GroupRowProps) {
    return <ExpandableGroupRow {...props} id={`tool:${props.tool.id}`} header={<>
        <RowLabel block={props.tool} metadata={props.metadata} />
        <div className="flex shrink-0 items-center gap-2">
            {props.timing.durationMs != null ? <span className="font-mono text-xs text-[var(--app-hint)]">{formatDuration(props.timing.durationMs)}</span> : null}
            <RowStatusBadge block={props.tool} />
        </div>
    </>} />
}

export function ToolGroupCard(props: {
    block: ToolGroupBlock
    metadata: SessionMetadataSummary | null
}) {
    const { t } = useTranslation()
    const ctx = useHappyChatContext()
    const contentId = useId()
    const [open, setOpen] = useChatCardExpansion(`group:${props.block.id}`, props.block.defaultOpen)
    const [isHydratingHistory, setIsHydratingHistory] = useState(false)
    const [historyExhausted, setHistoryExhausted] = useState(false)
    const now = useToolClock(props.block.tools.some(tool => tool.tool.state === 'running'))
    const hydrationRunRef = useRef(0)
    const groupTiming = getToolGroupTiming(props.block.tools, now)

    const timedTools = useMemo(() => props.block.tools.map(tool => ({
        tool, timing: getToolTimingDetails(tool.tool, now),
    })), [props.block.tools, now])

    useEffect(() => {
        hydrationRunRef.current += 1
        setIsHydratingHistory(false)
        setHistoryExhausted(false)
    }, [props.block.id, props.block.defaultOpen])

    useEffect(() => {
        if (!open) {
            hydrationRunRef.current += 1
            setIsHydratingHistory(false)
            setHistoryExhausted(false)
            return
        }
        if (!props.block.needsOlderHistory) {
            hydrationRunRef.current += 1
            setIsHydratingHistory(false)
            setHistoryExhausted(false)
            return
        }
        if (isHydratingHistory || historyExhausted) {
            return
        }
        if (ctx.isSyncingTail || ctx.isLoadingMoreMessages) {
            return
        }
        if (!ctx.hasMoreMessages) {
            hydrationRunRef.current += 1
            setIsHydratingHistory(false)
            setHistoryExhausted(true)
            return
        }

        const runId = hydrationRunRef.current + 1
        hydrationRunRef.current = runId
        setHistoryExhausted(false)
        setIsHydratingHistory(true)
        void ctx.loadOlderMessagesPreservingScroll()
            .then((result) => {
                if (hydrationRunRef.current !== runId) return
                setIsHydratingHistory(false)
                if (result === 'terminal-stop') {
                    setHistoryExhausted(true)
                }
            })
            .catch(() => {
                if (hydrationRunRef.current !== runId) return
                setIsHydratingHistory(false)
                setHistoryExhausted(true)
            })
    }, [
        open,
        props.block.needsOlderHistory,
        ctx.hasMoreMessages,
        ctx.isSyncingTail,
        ctx.isLoadingMoreMessages,
        ctx.loadOlderMessagesPreservingScroll,
        historyExhausted,
        isHydratingHistory,
    ])

    const title = formatGroupedHeaderTitle(props.block, t)
    const actionSummary = formatActionSummary(props.block, t)
    const primaryTitle = title === t('toolGroup.friendly.runCommands') && actionSummary ? actionSummary : title
    const exploration = props.block.presentationMode === 'codex-exploration'
    const groupState = props.block.summary.errorCount > 0 ? 'error'
        : groupTiming.running ? 'running' : props.block.summary.pendingCount > 0 ? 'pending' : 'completed'
    const showCount = primaryTitle !== actionSummary && props.block.presentationMode !== 'codex-exploration'

    return (
        <Card data-tool-card className="min-w-0 overflow-hidden rounded-lg border border-[var(--app-border)] bg-[color-mix(in_srgb,var(--app-tool-group-bg)_20%,var(--app-bg))] shadow-none">
            <CardHeader className="space-y-0 px-3 py-2" data-testid="tool-group-card-header">
                <button type="button" onClick={() => setOpen(value => !value)}
                    className="flex w-full items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
                    aria-expanded={open} aria-controls={contentId}>
                    <span className={cn('shrink-0', toolStatusColorClass(groupState))} aria-label={groupState === 'completed' ? undefined : t(`toolGroup.rowStatus.${groupState}`)}>
                        <ToolStatusIcon state={groupState} />
                    </span>
                    <CardTitle className="min-w-0 flex-1 truncate text-sm font-medium leading-5 text-[var(--app-fg)]" title={primaryTitle}>
                        {primaryTitle}
                    </CardTitle>
                    {showCount ? <span className="shrink-0 text-xs text-[var(--app-hint)]">{t('toolGroup.toolCount', { n: props.block.tools.length })}</span> : null}
                    {props.block.summary.pendingCount > 0 ? <span className="shrink-0 text-xs text-amber-600">{t('toolGroup.badge.pending', { n: props.block.summary.pendingCount })}</span> : null}
                    {props.block.summary.errorCount > 0 ? <span className="shrink-0 text-xs text-red-600">{t('toolGroup.badge.error', { n: props.block.summary.errorCount })}</span> : null}
                    {groupTiming.durationMs !== null ? <span className="shrink-0 text-xs tabular-nums text-[var(--app-hint)]">{formatDuration(groupTiming.durationMs)}</span> : null}
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[var(--app-hint)]"><ToolDisclosureIcon open={open} /></span>
                </button>
            </CardHeader>

            {open ? (
                <ChatCardExpansionProvider key={props.block.id}>
                <CardContent id={contentId} className="p-0">
                    <div className="flex min-w-0 flex-col">
                        {exploration ? timedTools.flatMap(({ tool, timing }) => getCodexCommandActions(tool).map((action, index) => (
                            <CodexExplorationRow key={`${tool.id}:${index}`} tool={tool} action={action} index={index} metadata={props.metadata} timing={timing} />
                        ))) : timedTools.map(({ tool, timing }) => (
                            <GroupToolRow key={tool.id} tool={tool} metadata={props.metadata} timing={timing} />
                        ))}
                    </div>

                    <ToolExecutionDetails>
                        <div className="pt-2"><ToolTimingDetails timing={groupTiming} /></div>
                    </ToolExecutionDetails>
                    {isHydratingHistory ? (
                        <div className="p-3 text-xs text-[var(--app-hint)]">
                            {t('toolGroup.loadingOlderHistory')}
                        </div>
                    ) : null}
                    {!isHydratingHistory && historyExhausted && props.block.needsOlderHistory ? (
                        <div className="p-3 text-xs text-[var(--app-hint)]">
                            {t('toolGroup.historyUnavailable')}
                        </div>
                    ) : null}
                </CardContent>
                </ChatCardExpansionProvider>
            ) : null}
        </Card>
    )
}

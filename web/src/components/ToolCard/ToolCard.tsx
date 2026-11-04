import { isGoalToolName } from './goalTools'
import { ChatCardExpansionProvider, useChatCardExpansion } from '@/components/AssistantChat/cardExpansion'
import { basename, resolveDisplayPath } from '@/utils/path'
import { TerminalContent } from './TerminalContent'
import { terminalOutput } from './toolResultData'
import { editLineCounts } from './editLineCounts'
import { commandPreview } from './commandPreview'
import { ToolDisclosureIcon } from './ToolDisclosureIcon'
import { ToolExecutionDetails } from './ToolExecutionDetails'
import { ToolCardLabel } from './ToolCardLabel'
import { codexPatchPaths } from './codexPatch'
import type { ChatBlock, ToolCallBlock } from '@/chat/types'
import type { ApiClient } from '@/api/client'
import type { SessionMetadataSummary } from '@/types/api'
import { memo, useMemo, useId, type ReactNode } from 'react'
import { getClaudeModelLabel, isObject, safeStringify } from '@hapi/protocol'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { CodeBlock } from '@/components/CodeBlock'
import { MarkdownRenderer } from '@/components/MarkdownRenderer'
import { PermissionFooter, permissionFooterContent } from '@/components/ToolCard/PermissionFooter'
import { CodexPlanFooter } from '@/components/ToolCard/CodexPlanFooter'
import { AskUserQuestionFooter } from '@/components/ToolCard/AskUserQuestionFooter'
import { RequestUserInputFooter } from '@/components/ToolCard/RequestUserInputFooter'
import { isAskUserQuestionToolName } from '@/components/ToolCard/askUserQuestion'
import { isRequestUserInputToolName } from '@/components/ToolCard/requestUserInput'
import { getToolPresentation, formatTerminalCommandTitle } from '@/components/ToolCard/knownTools'
import { getToolViewComponent } from '@/components/ToolCard/views/_all'
import { getToolResultViewComponent } from '@/components/ToolCard/views/_results'
import { formatTaskChildLabel, TaskStateIcon } from '@/components/ToolCard/helpers'
import { getToolTimingDetails, type ToolTiming } from './toolTiming'
import { useToolClock } from './useToolClock'
import { formatDuration, formatMessageTimestampTitle } from '@/chat/presentation'
import { getToolGroupActionKind, isTerminalToolBlock } from '@/chat/toolGroups'
import type { TerminalToolDisplayMode } from '@/hooks/useToolCardDisplayMode'
import { getInputStringAny } from '@/lib/toolInputUtils'
import { cn } from '@/lib/utils'
import { useTranslation } from '@/lib/use-translation'
import { TraceSection } from '@/components/ToolCard/trace'
import { isSubagentToolName } from '@/chat/subagentTool'

const ALWAYS_OPEN_TOOLS = new Set(['ExitPlanMode', 'exit_plan_mode', 'CursorCreatePlan', 'TodoWrite', 'update_plan'])

export function toolCardInitiallyExpanded(toolName: string, mode: TerminalToolDisplayMode): boolean {
    return mode === 'detailed' || ALWAYS_OPEN_TOOLS.has(toolName)
}

export { isTerminalToolBlock }

function formatCompactToolTimestamp(value: number): string {
    return new Date(value).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
    })
}

export function ToolTimingSummary(props: {
    startedAt: number | null
    completedAt: number | null
    durationMs: number | null
}) {
    const { t } = useTranslation()
    if (props.durationMs == null) return null

    // Collapsed headers carry only the duration — a wall-clock start and
    // finish read like progress-report noise next to the tool name. They stay
    // reachable on hover (title tooltip) and in the detail dialog, which
    // renders the full timing grid.
    const tooltip = [
        props.startedAt != null ? `${t('tool.startedAt')} ${formatCompactToolTimestamp(props.startedAt)}` : null,
        props.completedAt != null ? `${t('tool.completedAt')} ${formatCompactToolTimestamp(props.completedAt)}` : null,
        `${t('tool.duration')} ${formatDuration(props.durationMs)}`,
    ].filter((item): item is string => item !== null).join(' · ')

    return (
        <span className="inline-flex h-5 shrink-0 items-center text-xs tabular-nums text-[var(--app-hint)]" title={tooltip}>
            {formatDuration(props.durationMs)}
        </span>
    )
}

function ToolCardTimingSummary({ timing }: { timing: ToolTiming }) {
    return <ToolTimingSummary {...timing} />
}

export function ToolTimingDetails({ timing }: { timing: ToolTiming }) {
    const { t } = useTranslation()
    const { startedAt, completedAt, durationMs } = timing
    const rows = [
        startedAt != null ? [t('tool.startedAt'), formatMessageTimestampTitle(new Date(startedAt))] : null,
        completedAt != null ? [t('tool.completedAt'), formatMessageTimestampTitle(new Date(completedAt))] : null,
        durationMs != null ? [t('tool.duration'), formatDuration(durationMs)] : null,
    ].filter((row): row is string[] => row !== null)

    if (rows.length === 0) return null

    return (
        <div className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
            {rows.map(([label, value]) => (
                <div key={label} className="contents">
                    <span className="font-medium text-[var(--app-hint)]">{label}</span>
                    <span className="font-mono text-[var(--app-hint)]">{value}</span>
                </div>
            ))}
        </div>
    )
}

// Matches the full SDK model ids Claude Code echoes back for subagents
// (e.g. `claude-sonnet-4-5-20250929`, `claude-opus-4-8`) — a lowercase name,
// a major/minor version, and an optional 8-digit date suffix to discard.
const CLAUDE_SDK_MODEL_ID_PATTERN = /^claude-([a-z]+)-(\d+)-(\d+)(?:-\d{8})?$/

/**
 * Formats a raw model id for compact display in the subagent badge.
 *
 * Reuses this repo's existing "friendly label, else raw fallback" idiom
 * (see `getClaudeComposerModelOptions` in claudeModelOptions.ts, which does
 * `getClaudeModelLabel(model) ?? model`): `getClaudeModelLabel` only maps the
 * short preset aliases ('sonnet'/'opus'/'fable'), not the full SDK model ids
 * a subagent's own `model` field actually carries, so this adds a second,
 * narrow fallback that extracts just the name + version from the SDK id
 * shape and drops the date suffix. Anything that matches neither (Gemini,
 * Codex, OpenCode, or any future format) is returned as-is — this
 * deliberately doesn't try to parse formats it doesn't recognize.
 */
export function formatSubagentModelLabel(model: string): string {
    const presetLabel = getClaudeModelLabel(model)
    if (presetLabel) return presetLabel

    const match = model.match(CLAUDE_SDK_MODEL_ID_PATTERN)
    if (match) {
        const [, name, major, minor] = match
        return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${major}.${minor}`
    }

    return model
}

/**
 * Derives the model(s) a subagent (Task/Agent tool call) actually executed
 * under, from its own child blocks — not from the parent `ToolCallBlock.model`,
 * which reflects the *calling* session's model and would misattribute the
 * subagent's model if used directly (see reducerTimeline.ts sidechain handling).
 *
 * Every child block produced by reducing the subagent's sidechain carries the
 * `model` of the assistant message it came from. A subagent run can switch
 * models mid-run (e.g. `--fallback-model` kicking in under overload), so this
 * collects the distinct non-null/non-empty raw values in first-seen order —
 * the same "seenModels" pattern `aggregateResponseGroups`
 * (web/src/lib/assistant-runtime.ts) already uses for top-level multi-turn
 * message metadata, reused here rather than inventing a new convention — then
 * formats each for display and joins them. When a backend does not expose
 * child messages, an explicit per-invocation model is still authoritative.
 * The caller/session model is deliberately never used as a fallback.
 */
export function getSubagentModel(children: ChatBlock[], explicitModel?: string | null): string | null {
    const seenModels: string[] = []
    for (const child of children) {
        if ('model' in child && child.model && !seenModels.includes(child.model)) {
            seenModels.push(child.model)
        }
    }
    if (seenModels.length > 0) return seenModels.map(formatSubagentModelLabel).join(', ')
    return explicitModel ? formatSubagentModelLabel(explicitModel) : null
}

function getTaskSummaryChildren(block: ToolCallBlock): { visible: ToolCallBlock[]; remaining: number } | null {
    if (!isSubagentToolName(block.tool.name)) return null

    const children = block.children
        .filter((child): child is ToolCallBlock => child.kind === 'tool-call')
        .filter((child) => child.tool.state === 'pending' || child.tool.state === 'running' || child.tool.state === 'completed' || child.tool.state === 'error')

    if (children.length === 0) return null

    const visible = children.slice(-3)
    return { visible, remaining: children.length - visible.length }
}

function renderTaskSummary(
    block: ToolCallBlock,
    metadata: SessionMetadataSummary | null,
    t: (key: string, params?: Record<string, string | number>) => string,
): ReactNode | null {
    const summary = getTaskSummaryChildren(block)
    if (!summary) return null

    const visible = summary.visible
    const remaining = summary.remaining

    return (
        <div className="flex flex-col gap-1 px-1">
            <div className="flex flex-col gap-1">
                {visible.map((child) => (
                    <div key={child.id} className="flex items-center gap-2">
                        <div className="min-w-0 flex-1 font-mono text-xs text-[var(--app-hint)]">
                            <span className="mr-2 inline-block w-4 text-center align-middle">
                                <TaskStateIcon state={child.tool.state} />
                            </span>
                            <span className="align-middle break-all">
                                {formatTaskChildLabel(child, metadata, t)}
                            </span>
                        </div>
                    </div>
                ))}
                {remaining > 0 ? (
                    <div className="text-xs text-[var(--app-hint)] italic">
                        (+{remaining} more)
                    </div>
                ) : null}
            </div>
        </div>
    )
}

function renderToolInput(block: ToolCallBlock): ReactNode {
    const toolName = block.tool.name
    const input = block.tool.input

    // No invocation input (e.g. agy's async background-task results): show a
    // muted placeholder instead of dumping the literal "undefined"/"null".
    if (input === undefined || input === null) {
        return <div className="text-xs text-[var(--app-hint)]">—</div>
    }

    if (isSubagentToolName(toolName) && isObject(input) && typeof input.prompt === 'string') {
        return <MarkdownRenderer content={input.prompt} />
    }

    return <CodeBlock code={safeStringify(input)} language="json" title="Input" size="comfortable" scrollY />
}

export function ToolStatusIcon(props: { state: ToolCallBlock['tool']['state'] }) {
    if (props.state === 'completed') {
        return (
            <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
                <path d="M5.2 8.3l1.8 1.8 3.8-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        )
    }
    if (props.state === 'error') {
        return (
            <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
                <path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
        )
    }
    if (props.state === 'pending') {
        return (
            <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                <rect x="4.5" y="7" width="7" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M6 7V5.8a2 2 0 0 1 4 0V7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
        )
    }
    return (
        <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
        </svg>
    )
}

export function toolStatusColorClass(state: ToolCallBlock['tool']['state']): string {
    if (state === 'completed') return 'text-[var(--app-hint)]'
    if (state === 'error') return 'text-red-600'
    if (state === 'pending') return 'text-amber-600'
    return 'text-[var(--app-hint)]'
}

type ToolCardProps = {
    api: ApiClient
    sessionId: string
    metadata: SessionMetadataSummary | null
    terminalToolDisplayMode: TerminalToolDisplayMode
    disabled: boolean
    onDone: () => void
    block: ToolCallBlock
}

export function ToolExpandedContent(props: { block: ToolCallBlock; metadata: SessionMetadataSummary | null; timing: ToolTiming }) {
    const toolName = props.block.tool.name
    const terminal = isTerminalToolBlock(props.block)
    const FullToolView = getToolViewComponent(toolName, props.block.tool)
    const ResultToolView = getToolResultViewComponent(toolName, props.block)
    const answers = props.block.tool.permission?.answers
    const goalResultOnly = isGoalToolName(toolName) && !['pending', 'running'].includes(props.block.tool.state)
    const isQuestion = isAskUserQuestionToolName(toolName) || isRequestUserInputToolName(toolName)
    const pendingQuestion = isQuestion && props.block.tool.permission?.status === 'pending'
    const answeredQuestion = isQuestion && answers && Object.keys(answers).length > 0
    const fullWidthList = toolName === 'CodexPatch'
    const result = !answeredQuestion ? <ResultToolView block={props.block} metadata={props.metadata} presentation="expanded" /> : null
    return <ChatCardExpansionProvider key={props.block.id}><div className="min-w-0" data-tool-expanded>
        {terminal ? <TerminalContent block={props.block} /> : pendingQuestion ? null : <div className={fullWidthList ? undefined : 'space-y-3 px-3 pb-3'}>
            {goalResultOnly ? null : FullToolView ? <FullToolView block={props.block} metadata={props.metadata} presentation="expanded" /> : renderToolInput(props.block)}
            {fullWidthList ? <div className="space-y-3 p-3 empty:hidden">{result}</div> : result}
        </div>}
        <div className="px-3"><TraceSection block={props.block} metadata={props.metadata} /></div>
        <ToolExecutionDetails>
            <div className="space-y-2 py-2">
                <ToolTimingDetails timing={props.timing} />
                {terminal ? renderToolInput(props.block) : null}
            </div>
        </ToolExecutionDetails>
    </div></ChatCardExpansionProvider>
}

function ToolCardInner(props: ToolCardProps) {
    const isQuestion = isAskUserQuestionToolName(props.block.tool.name) || isRequestUserInputToolName(props.block.tool.name)
    const pendingQuestion = isQuestion && props.block.tool.permission?.status === 'pending'
    const now = useToolClock(props.block.tool.state === 'running' || (props.block.tool.state === 'pending' && pendingQuestion))
    const timing = getToolTimingDetails(props.block.tool, now)
    const { t } = useTranslation()
    const [detailsOpen, setDetailsOpen] = useChatCardExpansion(`tool:${props.block.id}`,
        pendingQuestion || toolCardInitiallyExpanded(props.block.tool.name, props.terminalToolDisplayMode))
    const contentId = useId()
    const presentation = useMemo(() => getToolPresentation({
        toolName: props.block.tool.name,
        input: props.block.tool.input,
        result: props.block.tool.result,
        description: props.block.tool.nativeTitle ?? props.block.tool.description,
        metadata: props.metadata,
        pending: props.block.tool.permission?.status === 'pending'
    }, t), [
        props.block.tool.name,
        props.block.tool.input,
        props.block.tool.result,
        props.block.tool.nativeTitle,
        props.block.tool.description,
        props.metadata,
        props.block.tool.permission?.status,
        t
    ])

    const toolName = props.block.tool.name
    const toolTitle = presentation.title
    const subtitle = presentation.subtitle ?? props.block.tool.description
    const taskSummary = renderTaskSummary(props.block, props.metadata, t)
    const subagentModel = isSubagentToolName(toolName)
        ? getSubagentModel(props.block.children, getInputStringAny(props.block.tool.input, ['model']))
        : null
    const isTerminalTool = isTerminalToolBlock(props.block)
    const permission = props.block.tool.permission
    const isAskUserQuestion = isAskUserQuestionToolName(toolName)
    const isRequestUserInput = isRequestUserInputToolName(toolName)
    const showsPermissionFooter = permissionFooterContent(permission, toolName, props.block.tool.input) !== null
    const stateColor = toolStatusColorClass(props.block.tool.state)
    const mutation = getToolGroupActionKind(props.block) === 'mutation'
    const lineCounts = useMemo(() => mutation ? editLineCounts(props.block.tool.input) : null, [mutation, props.block.tool.input])
    const command = isTerminalTool ? commandPreview(props.block.tool.input) : null
    const filePath = mutation ? getInputStringAny(props.block.tool.input, ['file_path', 'filePath', 'path']) : null
    const displayPath = filePath ? resolveDisplayPath(filePath, props.metadata) : null
    const patchFiles = toolName === 'CodexPatch' ? codexPatchPaths(props.block.tool.input) : []
    const patchAction = props.block.tool.state === 'completed' ? 'changed' : props.block.tool.state === 'running' ? 'changing' : 'change'
    const patchTitle = patchFiles.length > 0
        ? t(`tool.patch.${patchAction}.${patchFiles.length === 1 ? 'one' : 'many'}`, { n: patchFiles.length }) : null
    const terminalTitle = isTerminalTool && ['bash', 'sh', 'zsh', 'Terminal'].includes(toolTitle)
        ? formatTerminalCommandTitle(command) ?? toolTitle : toolTitle
    const headerTitle = patchTitle ?? (displayPath ? basename(displayPath) : mutation && subtitle ? subtitle : terminalTitle)
    const headerSubtitle = patchTitle ? basename(patchFiles[0])
        : isTerminalTool ? command : displayPath ? displayPath.slice(0, -basename(displayPath).length) : mutation ? null : subtitle
    const exitCode = isTerminalTool ? terminalOutput(props.block.tool.result).exitCode : null
    const showContent = detailsOpen
    const header = (
        <div className="flex items-center gap-2.5">
            <span className={cn('flex h-5 w-3 shrink-0 items-center justify-center', stateColor)} aria-label={props.block.tool.state === 'completed' ? undefined : t(`toolGroup.rowStatus.${props.block.tool.state}`)}>
                <ToolStatusIcon state={props.block.tool.state} />
            </span>
            <ToolCardLabel title={headerTitle} subtitle={showContent ? null : headerSubtitle}
                titleClassName={mutation && !patchTitle ? 'font-mono text-xs' : undefined} />
            {subagentModel ? <span className="hidden h-5 max-w-24 truncate text-xs leading-5 text-[var(--app-hint)] sm:inline" title={subagentModel}>{subagentModel}</span> : null}
            {lineCounts ? <span className="flex h-5 shrink-0 items-center gap-1.5 font-mono text-xs">
                <span className="text-emerald-600 dark:text-emerald-400">+{lineCounts.added}</span>
                <span className="text-red-600 dark:text-red-400">−{lineCounts.removed}</span>
            </span> : null}
            {exitCode != null && exitCode !== 0 ? <span className="inline-flex h-5 shrink-0 items-center text-[10px] text-red-600">exit {exitCode}</span> : null}
            <ToolCardTimingSummary timing={timing} />
            <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[var(--app-hint)]"><ToolDisclosureIcon open={showContent} /></span>
        </div>
    )

    return (
        <Card data-hapi-source-message-id={`tool-call:${props.block.id}`} data-tool-card className="min-w-0 overflow-hidden rounded-lg border border-[var(--app-border)] bg-[color-mix(in_srgb,var(--app-tool-card-bg)_20%,var(--app-bg))] shadow-none">
            <CardHeader className="space-y-0 px-3 py-2">
                <button type="button" className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
                    aria-expanded={showContent} aria-controls={contentId} onClick={() => setDetailsOpen(value => !value)}>
                    {header}
                </button>
            </CardHeader>
            <div id={contentId}>
                {showContent ? <ToolExpandedContent block={props.block} metadata={props.metadata} timing={timing} /> : taskSummary ? <div className="px-3 pb-2">{taskSummary}</div> : null}
            </div>
            {showsPermissionFooter || toolName === 'ExitPlanMode' || toolName === 'exit_plan_mode' ? (
                <CardContent hidden={isQuestion && !showContent} className="px-3 pb-3 pt-1">
                    {(toolName === 'ExitPlanMode' || toolName === 'exit_plan_mode') && !permission ? (
                        <CodexPlanFooter planId={props.block.tool.id} />
                    ) : null}
                    {isAskUserQuestion && permission?.status === 'pending' ? (
                        <AskUserQuestionFooter
                            api={props.api}
                            sessionId={props.sessionId}
                            tool={props.block.tool}
                            disabled={props.disabled}
                            onDone={props.onDone}
                        />
                    ) : isRequestUserInput && permission?.status === 'pending' ? (
                        <RequestUserInputFooter
                            api={props.api}
                            sessionId={props.sessionId}
                            tool={props.block.tool}
                            disabled={props.disabled}
                            onDone={props.onDone}
                        />
                    ) : (
                        <PermissionFooter
                            api={props.api}
                            sessionId={props.sessionId}
                            metadata={props.metadata}
                            tool={props.block.tool}
                            disabled={props.disabled}
                            onDone={props.onDone}
                        />
                    )}
                </CardContent>
            ) : null}
        </Card>
    )
}

export const ToolCard = memo(ToolCardInner)

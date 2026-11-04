import type { ComponentType } from 'react'
import type { ChatToolCall, ToolCallBlock } from '@/chat/types'
import type { SessionMetadataSummary } from '@/types/api'
import { CodexDiffView } from '@/components/ToolCard/views/CodexDiffView'
import { CodexPatchView } from '@/components/ToolCard/views/CodexPatchView'
import { EditView } from '@/components/ToolCard/views/EditView'
import { AskUserQuestionView } from '@/components/ToolCard/views/AskUserQuestionView'
import { RequestUserInputView } from '@/components/ToolCard/views/RequestUserInputView'
import { ExitPlanModeView } from '@/components/ToolCard/views/ExitPlanModeView'
import { CursorCreatePlanView } from '@/components/ToolCard/views/CursorCreatePlanView'
import { MultiEditView } from '@/components/ToolCard/views/MultiEditView'
import { TodoWriteView } from '@/components/ToolCard/views/TodoWriteView'
import { UpdatePlanView } from '@/components/ToolCard/views/UpdatePlanView'
import { WriteView } from '@/components/ToolCard/views/WriteView'
import { GoalView } from '@/components/ToolCard/views/GoalView'
import { canShowGoalPreview, isGoalToolName } from '@/components/ToolCard/goalTools'
import { getInputStringAny } from '@/lib/toolInputUtils'
import {
    getCodexAgentFieldRows,
    getCodexAgentPrompt
} from '@/components/ToolCard/codexAgents'

export type ToolViewProps = {
    block: ToolCallBlock
    metadata: SessionMetadataSummary | null
    presentation: 'expanded' | 'trace'
}

export type ToolViewComponent = ComponentType<ToolViewProps>

const SkillFullView: ToolViewComponent = ({ block }: ToolViewProps) => {
    const skillName = getInputStringAny(block.tool.input, ['skill'])
    return (
        <div className="text-sm text-[var(--app-fg)]">
            {skillName ?? 'Unknown skill'}
        </div>
    )
}

const CodexAgentView: ToolViewComponent = ({ block, presentation }: ToolViewProps) => {
    const input = block.tool.input
    const rows = getCodexAgentFieldRows(block.tool.name, input)
    const prompt = getCodexAgentPrompt(input)
    return (
        <div className="flex flex-col gap-2 text-sm">
            {presentation === 'expanded' && prompt ? (
                <div className="rounded-xl bg-[var(--app-subtle-bg)] px-3 py-2 text-[var(--app-fg)]">
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-[var(--app-hint)]">
                        Prompt
                    </div>
                    <div className="whitespace-pre-wrap break-words">{prompt}</div>
                </div>
            ) : null}
            {rows.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                    {rows.map((row) => (
                        <span
                            key={`${row.label}:${row.value}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-2 py-0.5 text-xs text-[var(--app-hint)]"
                        >
                            <span className="font-medium text-[var(--app-fg)]">{row.label}:</span>
                            <span className="truncate font-mono">{row.value}</span>
                        </span>
                    ))}
                </div>
            ) : null}
        </div>
    )
}

const toolViewRegistry: Record<string, ToolViewComponent> = {
    TodoWrite: TodoWriteView,
    update_plan: UpdatePlanView,
}

const toolFullViewRegistry: Record<string, ToolViewComponent> = {
    Edit: EditView,
    MultiEdit: MultiEditView,
    Write: WriteView,
    CodexDiff: CodexDiffView,
    CodexPatch: CodexPatchView,
    CodexAgent: CodexAgentView,
    Skill: SkillFullView,
    spawn_agent: CodexAgentView,
    send_input: CodexAgentView,
    send_message: CodexAgentView,
    resume_agent: CodexAgentView,
    followup_task: CodexAgentView,
    wait_agent: CodexAgentView,
    close_agent: CodexAgentView,
    interrupt_agent: CodexAgentView,
    list_agents: CodexAgentView,
    AskUserQuestion: AskUserQuestionView,
    ExitPlanMode: ExitPlanModeView,
    CursorAskQuestion: AskUserQuestionView,
    CursorCreatePlan: CursorCreatePlanView,
    ask_user_question: AskUserQuestionView,
    exit_plan_mode: ExitPlanModeView,
    request_user_input: RequestUserInputView
}

export function getToolViewComponent(toolName: string, tool?: Pick<ChatToolCall, 'input' | 'result' | 'state'>): ToolViewComponent | null {
    if (isGoalToolName(toolName)) return tool && canShowGoalPreview(tool) ? GoalView : null
    return getToolFullViewComponent(toolName) ?? toolViewRegistry[toolName] ?? null
}

export function getToolFullViewComponent(toolName: string): ToolViewComponent | null {
    return toolFullViewRegistry[toolName] ?? null
}

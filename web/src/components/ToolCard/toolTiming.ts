import { isAskUserQuestionToolName } from './askUserQuestion'
import { isRequestUserInputToolName } from './requestUserInput'
import type { ChatToolCall, ToolCallBlock } from '@/chat/types'
import { toolDurationMs } from './toolDuration'

export type ToolTiming = {
    startedAt: number | null
    completedAt: number | null
    durationMs: number | null
}

export function getToolTimingDetails(tool: ChatToolCall, now: number): ToolTiming {
    if (tool.state === 'pending' && tool.permission?.status === 'pending'
        && (isAskUserQuestionToolName(tool.name) || isRequestUserInputToolName(tool.name))) {
        const startedAt = tool.startedAt ?? tool.permission.createdAt ?? null
        return { startedAt, completedAt: null, durationMs: startedAt == null ? null : Math.max(0, now - startedAt) }
    }
    if (tool.state === 'pending') {
        return { startedAt: null, completedAt: null, durationMs: null }
    }

    const active = tool.state === 'running'
    const hasExecPair = tool.execStartedAt != null && tool.execCompletedAt != null
    const startedAt = tool.startUnavailable ? null : active || !hasExecPair
        ? (tool.startedAt ?? tool.createdAt)
        : tool.execStartedAt
    const completedAt = active
        ? null
        : (hasExecPair ? tool.execCompletedAt : tool.completedAt)
    const liveDurationMs = active && startedAt != null ? Math.max(0, now - startedAt) : null

    return {
        startedAt,
        completedAt,
        durationMs: toolDurationMs(tool) ?? liveDurationMs,
    }
}

export function getToolGroupTiming(tools: ToolCallBlock[], now: number): {
    startedAt: number | null
    completedAt: number | null
    durationMs: number | null
    running: boolean
} {
    const startedValues = tools
        .filter((tool) => tool.tool.state !== 'pending')
        .map((tool) => tool.tool.startedAt ?? tool.tool.createdAt)
        .filter((value): value is number => Number.isFinite(value))
    const startedAt = !tools.some(tool => tool.tool.startUnavailable) && startedValues.length > 0
        ? Math.min(...startedValues) : null
    const running = tools.some((tool) => tool.tool.state === 'running')
    const allFinished = tools.length > 0 && tools.every((tool) => tool.tool.state === 'completed' || tool.tool.state === 'error')
    const completedValues = allFinished
        ? tools.map((tool) => tool.tool.completedAt).filter((value): value is number => value != null && Number.isFinite(value))
        : []
    const completedAt = allFinished && completedValues.length === tools.length ? Math.max(...completedValues) : null
    const durationEnd = running ? now : completedAt
    const durationMs = startedAt != null && durationEnd != null && durationEnd >= startedAt
        ? durationEnd - startedAt
        : null

    return { startedAt, completedAt, durationMs, running }
}

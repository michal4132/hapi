import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { ChatToolCall, ToolCallBlock } from '@/chat/types'
import type { ApiClient } from '@/api/client'
import { getToolTimingDetails } from './toolTiming'
import { ToolCard, ToolExpandedContent } from '@/components/ToolCard/ToolCard'
import { ChatCardExpansionProvider } from '@/components/AssistantChat/cardExpansion'
import { formatMessageTimestampTitle } from '@/chat/presentation'
import { I18nProvider } from '@/lib/i18n-context'

function renderExpanded(block: ToolCallBlock) {
    return render(<I18nProvider>
        <ToolExpandedContent block={block} metadata={null} timing={getToolTimingDetails(block.tool, Date.now())} />
    </I18nProvider>)
}

function makeBlock(tool: Partial<ChatToolCall>): ToolCallBlock {
    return {
        kind: 'tool-call',
        id: 'tool-1',
        localId: null,
        createdAt: 0,
        tool: {
            id: 'tool-1',
            name: 'Bash',
            state: 'completed',
            input: { command: 'ls' },
            createdAt: 0,
            startedAt: 0,
            completedAt: 0,
            execStartedAt: null,
            execCompletedAt: null,
            description: null,
            result: 'ok',
            ...tool,
        },
        children: [],
    }
}

describe('ToolExpandedContent — execution timing', () => {
    it('shares one clock between header and details and stops it on completion', () => {
        vi.useFakeTimers()
        vi.setSystemTime(5000)
        const interval = vi.spyOn(globalThis, 'setInterval')
        const clear = vi.spyOn(globalThis, 'clearInterval')
        const running = makeBlock({ state: 'running', startedAt: 1000, completedAt: null })
        const card = (block: ToolCallBlock) => <I18nProvider><ChatCardExpansionProvider>
            <ToolCard block={block} api={{} as ApiClient} sessionId="timing" metadata={null}
                terminalToolDisplayMode="detailed" disabled={false} onDone={() => {}} />
        </ChatCardExpansionProvider></I18nProvider>
        const view = render(card(running))
        try {
            const header = view.container.querySelector<HTMLButtonElement>('[data-tool-card] > div > button')!
            const details = screen.getByText('Execution details').closest('details')!
            fireEvent.click(screen.getByText('Execution details'))
            expect(within(header).getByText('4.0s')).toHaveAttribute('title', expect.stringContaining(new Date(1000).toLocaleTimeString(undefined, {
                hour: 'numeric', minute: '2-digit', second: '2-digit',
            })))
            expect(within(details).getByText(formatMessageTimestampTitle(new Date(1000)))).toBeVisible()
            expect(within(details).getByText('4.0s')).toBeVisible()
            expect(interval).toHaveBeenCalledTimes(1)

            act(() => vi.advanceTimersByTime(1000))
            expect(within(header).getByText('5.0s')).toBeVisible()
            expect(within(details).getByText('5.0s')).toBeVisible()
            view.rerender(card({ ...running, tool: { ...running.tool, state: 'completed', completedAt: 6000 } }))
            expect(clear).toHaveBeenCalledWith(interval.mock.results[0].value)
            act(() => vi.advanceTimersByTime(3000))
            expect(within(header).getByText('5.0s')).toBeVisible()
            expect(within(details).getByText('5.0s')).toBeVisible()
            expect(interval).toHaveBeenCalledTimes(1)
        } finally {
            view.unmount()
            vi.restoreAllMocks()
            vi.useRealTimers()
        }
    })

    it('shows a Duration row for a completed tool', () => {
        renderExpanded(makeBlock({ state: 'completed', startedAt: 1000, completedAt: 3500 }))
        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.getByText('2.5s')).toBeTruthy()
    })

    it('shows a Duration row for an error tool that completed', () => {
        renderExpanded(makeBlock({ state: 'error', startedAt: 1000, completedAt: 1800 }))
        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.getByText('0.8s')).toBeTruthy()
    })

    it('shows start and live duration but no finish while running', () => {
        renderExpanded(makeBlock({ state: 'running', startedAt: 1000, completedAt: null }))
        expect(screen.getByText('Started')).toBeTruthy()
        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.queryByText('Finished')).toBeNull()
    })

    it('does not show a Duration row on clock skew (completedAt precedes startedAt)', () => {
        renderExpanded(makeBlock({ state: 'completed', startedAt: 3500, completedAt: 1000 }))
        expect(screen.queryByText('Duration')).toBeNull()
    })

    it('does not show a Duration row while pending (no startedAt, no completedAt)', () => {
        renderExpanded(makeBlock({ state: 'pending', startedAt: null, completedAt: null }))
        expect(screen.queryByText('Duration')).toBeNull()
    })

    it('coexists with the Trace section summary on a completed Task tool call', () => {
        // Task/CodexAgent tool calls render their own Trace section summary
        // (children count/tokens/duration, self-reported by the tool result) in
        // the same expanded card. This guards against the two duration sources
        // (hub wall-clock vs. tool-self-reported) silently clashing or crashing
        // when both are present.
        const child = makeBlock({ id: 'child-1', name: 'Read', state: 'completed' })
        const block: ToolCallBlock = {
            kind: 'tool-call',
            id: 'task-1',
            localId: null,
            createdAt: 0,
            children: [child],
            tool: {
                id: 'task-1',
                name: 'Task',
                state: 'completed',
                input: { subagent_type: 'Explore' },
                createdAt: 0,
                startedAt: 1000,
                completedAt: 3500,
                execStartedAt: null,
                execCompletedAt: null,
                description: null,
                result: { totalDurationMs: 2400, totalTokens: 1000, totalToolUseCount: 1 },
            },
        }

        renderExpanded(block)

        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.getByText('2.5s')).toBeTruthy()
        expect(screen.getByText('Trace')).toBeTruthy()
    })

    it('prefers the claude execution-machine timestamps over hub receive time when both are present', () => {
        // Hub receipt shows an inflated 2.5s window (hub queue/transport
        // overhead); the claude entries themselves show the true 2.0s.
        renderExpanded(makeBlock({
            state: 'completed',
            startedAt: 1000,
            completedAt: 3500,
            execStartedAt: 1100,
            execCompletedAt: 3100,
        }))
        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.getByText('2.0s')).toBeTruthy()
    })

    it('falls back to the hub receive time when exec timestamps are absent (non-Claude agent, no regression)', () => {
        renderExpanded(makeBlock({
            state: 'completed',
            startedAt: 1000,
            completedAt: 3500,
            execStartedAt: null,
            execCompletedAt: null,
        }))
        expect(screen.getByText('Duration')).toBeTruthy()
        expect(screen.getByText('2.5s')).toBeTruthy()
    })

    it('shows start and finish timestamps for a completed tool', () => {
        renderExpanded(makeBlock({
            state: 'completed',
            startedAt: 1_700_000_000_000,
            completedAt: 1_700_000_002_500,
        }))
        expect(screen.getByText('Started')).toBeTruthy()
        expect(screen.getByText('Finished')).toBeTruthy()
        expect(screen.getByText('Duration')).toBeTruthy()
    })
})

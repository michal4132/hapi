import { getToolTimingDetails } from './toolTiming'
import { describe, expect, it } from 'vitest'
import { formatSubagentModelLabel, getSubagentModel, isTerminalToolBlock, toolCardInitiallyExpanded } from '@/components/ToolCard/ToolCard'
import { getToolGroupActionKind } from '@/chat/toolGroups'
import type { AgentTextBlock, ChatBlock, ToolCallBlock } from '@/chat/types'

function makeAgentTextBlock(overrides: Partial<AgentTextBlock> = {}): AgentTextBlock {
    return {
        kind: 'agent-text',
        id: 'agent-text-1',
        localId: null,
        createdAt: 0,
        text: 'hello',
        model: null,
        ...overrides
    }
}

function makeToolCallChild(overrides: Partial<ToolCallBlock> = {}): ToolCallBlock {
    return {
        kind: 'tool-call',
        id: 'tool-1',
        localId: null,
        createdAt: 0,
        model: null,
        tool: {
            id: 'tool-1',
            name: 'Bash',
            state: 'completed',
            input: {},
            createdAt: 0,
            startedAt: 0,
            completedAt: 0,
            execStartedAt: null,
            execCompletedAt: null,
            description: null
        },
        children: [],
        ...overrides
    }
}

describe('ToolCard initial expansion', () => {
    it('starts compact tools collapsed while keeping plans readable', () => {
        expect(toolCardInitiallyExpanded('Bash', 'compact')).toBe(false)
        expect(toolCardInitiallyExpanded('Edit', 'compact')).toBe(false)
        expect(toolCardInitiallyExpanded('Bash', 'detailed')).toBe(true)
        expect(toolCardInitiallyExpanded('bash', 'compact')).toBe(false)
        expect(toolCardInitiallyExpanded('bash', 'detailed')).toBe(true)
        expect(toolCardInitiallyExpanded('ExitPlanMode', 'compact')).toBe(true)
    })

    it('uses normalized aliases and ACP native kinds for terminal display', () => {
        const alias = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                name: 'Shell',
            },
        })
        const acp = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                name: 'Running project checks',
                nativeKind: 'execute',
            },
        })

        for (const block of [alias, acp]) {
            const isTerminalTool = isTerminalToolBlock(block)
            expect(isTerminalTool).toBe(true)
        }
    })

    it('keeps Codex user-shell read/search cards terminal-style', () => {
        const block = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                name: 'CodexBash',
                input: {
                    command: 'cat README.md',
                    command_source: 'userShell',
                    command_actions: [{ type: 'read', command: 'cat README.md', name: 'README.md', path: '/repo/README.md' }],
                },
            },
        })

        expect(getToolGroupActionKind(block)).toBe('read')
        expect(isTerminalToolBlock(block)).toBe(true)
    })

})

describe('getToolTimingDetails', () => {
    it('shows start, finish, and duration for completed tools', () => {
        const tool = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                createdAt: 900,
                startedAt: 1_000,
                completedAt: 4_000,
                execStartedAt: 1_500,
                execCompletedAt: 3_500,
            },
        }).tool

        expect(getToolTimingDetails(tool, 10_000)).toEqual({
            startedAt: 1_500,
            completedAt: 3_500,
            durationMs: 2_000,
        })
    })

    it('shows a live duration and omits finish while a tool is running', () => {
        const tool = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                state: 'running',
                createdAt: 900,
                startedAt: 1_000,
                completedAt: null,
                execStartedAt: 1_200,
                execCompletedAt: null,
            },
        }).tool

        expect(getToolTimingDetails(tool, 4_000)).toEqual({
            startedAt: 1_000,
            completedAt: null,
            durationMs: 3_000,
        })
    })

    it('keeps start, finish, and duration on the hub clock when exec timing is incomplete', () => {
        const tool = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                createdAt: 900,
                startedAt: 1_000,
                completedAt: 4_000,
                execStartedAt: 1_500,
                execCompletedAt: null,
            },
        }).tool

        expect(getToolTimingDetails(tool, 10_000)).toEqual({
            startedAt: 1_000,
            completedAt: 4_000,
            durationMs: 3_000,
        })
    })

    it('does not present a pending tool as started', () => {
        const tool = makeToolCallChild({
            tool: {
                ...makeToolCallChild().tool,
                state: 'pending',
                startedAt: null,
                completedAt: null,
            },
        }).tool

        expect(getToolTimingDetails(tool, 4_000)).toEqual({
            startedAt: null,
            completedAt: null,
            durationMs: null,
        })
    })
})

describe('formatSubagentModelLabel', () => {
    it('uses getClaudeModelLabel for a preset alias', () => {
        expect(formatSubagentModelLabel('opus')).toBe('Opus')
        expect(formatSubagentModelLabel('fable')).toBe('Fable')
    })

    it('extracts name + version from a full SDK model id, dropping the date suffix', () => {
        expect(formatSubagentModelLabel('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
        expect(formatSubagentModelLabel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
        expect(formatSubagentModelLabel('claude-opus-4-8')).toBe('Opus 4.8')
    })

    it('falls back to the raw string for formats it does not recognize', () => {
        expect(formatSubagentModelLabel('gemini-3-flash-preview')).toBe('gemini-3-flash-preview')
        expect(formatSubagentModelLabel('some-completely-unfamiliar-id')).toBe('some-completely-unfamiliar-id')
    })
})

describe('getSubagentModel', () => {
    it('returns null when there are no children', () => {
        expect(getSubagentModel([])).toBeNull()
    })

    it('returns null when no child carries a model', () => {
        const children: ChatBlock[] = [makeAgentTextBlock({ model: null }), makeToolCallChild({ model: null })]
        expect(getSubagentModel(children)).toBeNull()
    })

    it('uses an explicit invocation model when child messages do not expose one', () => {
        expect(getSubagentModel([], 'gpt-5.6-terra')).toBe('gpt-5.6-terra')
    })

    it('prefers the executed child model over an explicit invocation model', () => {
        expect(getSubagentModel(
            [makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' })],
            'gpt-5.6-terra'
        )).toBe('Haiku 4.5')
    })

    it('returns the single formatted model when every carrying child agrees, across mixed block kinds', () => {
        const children: ChatBlock[] = [
            makeToolCallChild({ model: null }),
            makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' }),
            makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' })
        ]
        expect(getSubagentModel(children)).toBe('Haiku 4.5')
    })

    it('picks up a non-null model from a ToolCallBlock child, not just AgentTextBlock', () => {
        const children: ChatBlock[] = [
            makeAgentTextBlock({ model: null }),
            makeToolCallChild({ model: 'claude-haiku-4-5-20251001' })
        ]
        expect(getSubagentModel(children)).toBe('Haiku 4.5')
    })

    it('joins distinct formatted models in first-seen order when the subagent switches mid-run (e.g. --fallback-model)', () => {
        const children: ChatBlock[] = [
            makeAgentTextBlock({ model: 'claude-sonnet-4-5-20250929' }),
            makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' })
        ]
        expect(getSubagentModel(children)).toBe('Sonnet 4.5, Haiku 4.5')
    })

    it('dedups a raw model value that repeats across turns instead of listing it twice', () => {
        const children: ChatBlock[] = [
            makeAgentTextBlock({ model: 'claude-sonnet-4-5-20250929' }),
            makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' }),
            makeAgentTextBlock({ model: 'claude-sonnet-4-5-20250929' })
        ]
        expect(getSubagentModel(children)).toBe('Sonnet 4.5, Haiku 4.5')
    })

    it('ignores empty-string model values', () => {
        const children: ChatBlock[] = [makeAgentTextBlock({ model: '' }), makeAgentTextBlock({ model: 'claude-haiku-4-5-20251001' })]
        expect(getSubagentModel(children)).toBe('Haiku 4.5')
    })
})

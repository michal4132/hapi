import { getToolGroupTiming } from './toolTiming'
import { useCallback, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ToolCallBlock } from '@/chat/types'
import type { ToolGroupBlock } from '@/chat/toolGroups'
import {
    HappyChatProvider,
    type OlderHistoryLoadResult
} from '@/components/AssistantChat/context'
import { ToolGroupCard } from '@/components/ToolCard/ToolGroupCard'
import { I18nProvider } from '@/lib/i18n-context'

function makeToolBlock(id: string, name: string, input: unknown = {}): ToolCallBlock {
    return {
        kind: 'tool-call',
        id,
        localId: null,
        createdAt: 1,
        invokedAt: null,
        tool: {
            id,
            name,
            state: 'completed',
            input,
            createdAt: 1,
            startedAt: 1,
            completedAt: 2,
            execStartedAt: null,
            execCompletedAt: null,
            description: null,
            result: { content: 'done' },
            permission: undefined,
        },
        children: [],
    }
}

function makeGroup(overrides: Partial<ToolGroupBlock> = {}): ToolGroupBlock {
    const tools = overrides.tools ?? [
        makeToolBlock('read-1', 'Read', { file_path: 'repo/src/a.ts' }),
        makeToolBlock('bash-1', 'Bash', { command: 'bun test' })
    ]
    return {
        kind: 'tool-group',
        id: 'tool-group:read-1',
        createdAt: 1,
        invokedAt: null,
        firstToolId: tools[0].id,
        lastToolId: tools[tools.length - 1].id,
        tools,
        defaultOpen: false,
        historyState: 'complete',
        needsOlderHistory: false,
        summary: {
            totalTools: tools.length,
            countsByKind: {
                read: 1,
                search: 0,
                command: 1,
                mutation: 0,
                web: 0,
                other: 0,
            },
            fileTargets: ['repo/src/a.ts'],
            commandTargets: ['bun test'],
            searchTargets: [],
            urlTargets: [],
            otherTargets: [],
            errorCount: 0,
            runningCount: 0,
            pendingCount: 0,
        },
        ...overrides,
    }
}

function renderCard(block: ToolGroupBlock, options?: {
    loadOlder?: () => Promise<OlderHistoryLoadResult>
    hasMore?: boolean
    isSyncingTail?: boolean
    isLoadingMore?: boolean
}) {
    const loadOlderMessagesPreservingScroll = options?.loadOlder
        ?? vi.fn(async () => 'terminal-stop' as const)
    return render(
        <I18nProvider>
            <HappyChatProvider value={{
                api: {} as never,
                sessionId: 'session-1',
                metadata: { path: 'repo', host: 'local' },
                terminalToolDisplayMode: 'detailed',
                showSessionSummaryInChat: false,
                disabled: false,
                onRefresh: vi.fn(),
                hasMoreMessages: options?.hasMore ?? false,
                isSyncingTail: options?.isSyncingTail ?? false,
                isLoadingMoreMessages: options?.isLoadingMore ?? false,
                loadOlderMessagesPreservingScroll,
            }}>
                <ToolGroupCard block={block} metadata={{ path: 'repo', host: 'local' }} />
            </HappyChatProvider>
        </I18nProvider>
    )
}

describe('ToolGroupCard', () => {
    afterEach(() => {
        cleanup()
    })

    it('renders a collapsed target-first header', () => {
        const view = renderCard(makeGroup())

        expect(screen.getByRole('button', { name: /inspect a\.ts/i })).toHaveAttribute('aria-expanded', 'false')
        expect(screen.getByText('2 actions')).toBeInTheDocument()
        expect(screen.queryByText('Started')).not.toBeInTheDocument()
        expect(screen.queryByText('Actions 2')).not.toBeInTheDocument()
        expect(within(view.container).getByTestId('tool-group-card-header')).toHaveClass('px-3', 'py-2')
        expect(screen.queryByText('src/a.ts')).not.toBeInTheDocument()
        expect(screen.queryByText('bun test')).not.toBeInTheDocument()
    })

    it('derives completed group wall-clock timing from the earliest start and latest finish', () => {
        const first = makeToolBlock('read-1', 'Read')
        first.tool.startedAt = 1_000
        first.tool.completedAt = 2_000
        const second = makeToolBlock('bash-1', 'Bash')
        second.tool.startedAt = 1_500
        second.tool.completedAt = 4_000

        expect(getToolGroupTiming([first, second], 10_000)).toEqual({
            startedAt: 1_000,
            completedAt: 4_000,
            durationMs: 3_000,
            running: false,
        })
    })

    it('uses one group clock for row headers and expanded execution details', () => {
        vi.useFakeTimers()
        vi.setSystemTime(5000)
        const interval = vi.spyOn(globalThis, 'setInterval')
        const tools = ['first', 'second'].map((id, index) => {
            const block = makeToolBlock(id, 'Bash', { command: `echo ${id}` })
            block.tool = { ...block.tool, state: 'running', startedAt: 1000 + index * 1000, completedAt: null }
            return block
        })
        const view = renderCard(makeGroup({ tools, defaultOpen: true }))
        try {
            const [first, second] = Array.from(view.container.querySelectorAll<HTMLElement>('[data-group-tool-row]'))
            const firstHeader = within(first).getByRole('button', { expanded: false })
            fireEvent.click(firstHeader)
            fireEvent.click(within(first).getByText('Execution details'))
            const details = within(first).getByText('Execution details').closest('details')!
            expect(within(firstHeader).getByText('4.0s')).toBeVisible()
            expect(within(details).getByText('4.0s')).toBeVisible()
            act(() => vi.advanceTimersByTime(1000))
            expect(within(firstHeader).getByText('5.0s')).toBeVisible()
            expect(within(details).getByText('5.0s')).toBeVisible()
            expect(within(second).getByText('4.0s')).toBeVisible()
            fireEvent.click(within(second).getByRole('button', { expanded: false }))
            expect(firstHeader).toHaveAttribute('aria-expanded', 'false')
            expect(interval).toHaveBeenCalledTimes(1)
        } finally {
            view.unmount()
            vi.restoreAllMocks()
            vi.useRealTimers()
        }
    })

    it('shows only live duration and a spinner while collapsed and running', () => {
        const startedAt = Date.now() - 5_000
        const completed = makeToolBlock('read-1', 'Read')
        completed.tool.startedAt = startedAt
        completed.tool.completedAt = startedAt + 1_000
        const running = makeToolBlock('bash-1', 'Bash')
        running.tool.state = 'running'
        running.tool.startedAt = startedAt + 1_000
        running.tool.completedAt = null

        const group = makeGroup({
            tools: [completed, running],
            summary: {
                ...makeGroup().summary,
                runningCount: 1,
            },
        })
        const view = renderCard(group)

        expect(screen.queryByText('Started')).not.toBeInTheDocument()
        expect(screen.queryByText('Duration')).not.toBeInTheDocument()
        expect(screen.queryByText('Finished')).not.toBeInTheDocument()
        expect(screen.getByText(/5\.0s|6\.0s/).parentElement).toHaveClass('items-center')
        expect(screen.getByText(/5\.0s|6\.0s/)).toHaveClass('shrink-0')
        expect(within(view.container).getByLabelText('Running')).toBeInTheDocument()
    })

    it('keeps full timing in expanded execution details', () => {
        const startedAt = Date.now() - 4_000
        const first = makeToolBlock('read-1', 'Read')
        first.tool.startedAt = startedAt
        first.tool.completedAt = startedAt + 1_000
        const second = makeToolBlock('bash-1', 'Bash')
        second.tool.startedAt = startedAt + 1_000
        second.tool.completedAt = startedAt + 4_000

        renderCard(makeGroup({ tools: [first, second] }))

        expect(screen.queryByText('Started')).not.toBeInTheDocument()
        expect(screen.getByText('4.0s')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { expanded: false }))
        fireEvent.click(screen.getByText('Execution details'))
        expect(screen.getByText('Started')).toBeVisible()
        expect(screen.getByText('Finished')).toBeVisible()
    })

    it('expands to show compact rows and expands full content inline per row', async () => {
        const view = renderCard(makeGroup())
        const groupToggle = within(view.container).getByRole('button', { name: /inspect a\.ts/i })

        expect(view.container.querySelector('svg[data-state="closed"]')).toBeInTheDocument()
        fireEvent.click(groupToggle)
        expect(groupToggle).toHaveAttribute('aria-expanded', 'true')
        expect(view.container.querySelector('svg[data-state="open"]')).toBeInTheDocument()
        expect(screen.getByText('2 actions')).toBeInTheDocument()
        expect(screen.getByText('src/a.ts')).toBeInTheDocument()
        expect(screen.getByText('bun test')).toBeInTheDocument()

        const firstRowButton = within(view.container)
            .getAllByRole('button')
            .find((button) => button !== groupToggle)

        expect(firstRowButton).toBeDefined()
        fireEvent.click(firstRowButton!)

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(firstRowButton).toHaveAttribute('aria-expanded', 'true')
        expect(view.container.querySelector('[data-tool-expanded]')).toBeInTheDocument()
        fireEvent.click(firstRowButton!)
        expect(view.container.querySelector('[data-tool-expanded]')).not.toBeInTheDocument()
    })

    it.each([
        ['standard', 0], ['standard', 2], ['codex-exploration', 0], ['codex-exploration', 2],
    ] as const)('keeps nonzero exit codes in the %s/%i row header without a duplicate footer', (mode, exitCode) => {
        const tool = makeToolBlock('search', 'CodexBash', {
            command: 'rg answer source.ts',
            command_actions: [{ type: 'search', command: 'rg answer source.ts', query: 'answer', path: 'source.ts' }],
        })
        tool.tool.state = exitCode === 0 ? 'completed' : 'error'
        tool.tool.result = { stdout: '', stderr: exitCode === 0 ? '' : 'Search failed', exit_code: exitCode }
        const { container } = renderCard(makeGroup({
            tools: [tool], defaultOpen: true,
            presentationMode: mode === 'codex-exploration' ? mode : undefined,
        }))
        const row = container.querySelector<HTMLElement>('[data-group-tool-row], [data-exploration-row]')!
        const toggle = within(row).getByRole('button', { expanded: false })
        if (exitCode !== 0) expect(within(toggle).getByText(`exit ${exitCode}`)).toBeVisible()
        else expect(within(row).queryByText('exit 0')).not.toBeInTheDocument()
        fireEvent.click(toggle)
        expect(within(row).queryAllByText(`exit ${exitCode}`)).toHaveLength(exitCode === 0 ? 0 : 1)
        fireEvent.click(within(row).getByText('Execution details'))
        expect(within(row).queryAllByText(`exit ${exitCode}`)).toHaveLength(exitCode === 0 ? 0 : 1)
    })

    it('shows structured Codex exploration actions by default without a generic action count', () => {
        const tools = [
            makeToolBlock('codex-read', 'CodexBash', {
                command: 'cat package.json',
                command_actions: [{
                    type: 'read',
                    command: 'cat package.json',
                    name: 'package.json',
                    path: '/repo/package.json'
                }]
            }),
            makeToolBlock('codex-search', 'CodexBash', {
                command: 'rg nativeTitle web/src',
                command_actions: [{
                    type: 'search',
                    command: 'rg nativeTitle web/src',
                    query: 'nativeTitle',
                    path: 'web/src'
                }]
            })
        ]
        const view = renderCard(makeGroup({
            tools,
            defaultOpen: true,
            presentationMode: 'codex-exploration',
            summary: {
                totalTools: 2,
                countsByKind: { read: 0, search: 0, command: 2, mutation: 0, web: 0, other: 0 },
                fileTargets: [],
                commandTargets: ['cat package.json', 'rg nativeTitle web/src'],
                searchTargets: [],
                urlTargets: [],
                otherTargets: [],
                errorCount: 0,
                runningCount: 0,
                pendingCount: 0,
            }
        }))

        expect(within(view.container).getByRole('button', { name: /^explored\b/i })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('Read')).toBeInTheDocument()
        expect(screen.getByText('package.json')).toBeInTheDocument()
        expect(screen.getByText('Search')).toBeInTheDocument()
        expect(screen.getByText('nativeTitle in web/src')).toBeInTheDocument()
        expect(screen.queryByText('2 actions')).not.toBeInTheDocument()

        const read = screen.getByRole('button', { name: 'Read package.json' })
        const search = screen.getByRole('button', { name: 'Search nativeTitle in web/src' })
        expect(read).toHaveAttribute('aria-expanded', 'false')
        fireEvent.click(read)
        expect(read).toHaveAttribute('aria-expanded', 'true')
        const readContent = document.getElementById(read.getAttribute('aria-controls')!)!
        expect(read.closest('[data-exploration-row]')).toContainElement(readContent)
        expect(within(readContent).getByText('cat package.json')).toBeVisible()
        expect(readContent.querySelector('[data-tool-expanded]')).toBeInTheDocument()
        expect(search.closest('[data-exploration-row]')?.querySelector('[data-tool-expanded]')).toBeNull()
        fireEvent.click(search)
        expect(read).toHaveAttribute('aria-expanded', 'false')
        expect(readContent.querySelector('[data-tool-expanded]')).toBeNull()
        expect(search).toHaveAttribute('aria-expanded', 'true')
        const searchContent = document.getElementById(search.getAttribute('aria-controls')!)!
        expect(search.closest('[data-exploration-row]')).toContainElement(searchContent)
        expect(within(searchContent).getByText('rg nativeTitle web/src')).toBeVisible()
        expect(screen.queryByRole('dialog')).toBeNull()
        fireEvent.click(search)
        expect(search).toHaveAttribute('aria-expanded', 'false')
    })

    it('closes sibling exploration rows and keeps the group open', () => {
        const tool = makeToolBlock('read-two', 'CodexBash', {
            command: 'cat a.ts b.ts',
            command_actions: [
                { type: 'read', command: 'cat a.ts', name: 'a.ts', path: '/repo/a.ts' },
                { type: 'read', command: 'cat b.ts', name: 'b.ts', path: '/repo/b.ts' },
            ],
        })
        const view = renderCard(makeGroup({ tools: [tool], defaultOpen: true, presentationMode: 'codex-exploration' }))
        const first = screen.getByRole('button', { name: 'Read a.ts' })
        const second = screen.getByRole('button', { name: 'Read b.ts' })
        fireEvent.click(first)
        fireEvent.click(second)
        expect(first).toHaveAttribute('aria-expanded', 'false')
        expect(second).toHaveAttribute('aria-expanded', 'true')
        expect(view.container.querySelectorAll('[data-tool-expanded]')).toHaveLength(1)
        expect(second.closest('[data-exploration-row]')?.querySelector('[data-tool-expanded]')).toBeInTheDocument()
        const header = within(view.container).getByRole('button', { name: /^explored\b/i })
        expect(header).toHaveAttribute('aria-expanded', 'true')
        const execution = view.container.querySelector<HTMLDetailsElement>('[data-tool-card] > div:last-child > details')!
        fireEvent.click(execution.querySelector('summary')!)
        expect(second).toHaveAttribute('aria-expanded', 'false')
        expect(execution.open).toBe(true)
        expect(header).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(first)
        expect(execution.open).toBe(false)
        expect(first).toHaveAttribute('aria-expanded', 'true')
    })

    it('uses a neutral header for all-generic tool groups without duplicate counters', () => {
        const tools = Array.from({ length: 25 }, (_, index) => makeToolBlock(`tool-${index + 1}`, 'Tool', { name: `Tool ${index + 1}` }))
        const view = renderCard(makeGroup({
            tools,
            summary: {
                totalTools: tools.length,
                countsByKind: {
                    read: 0,
                    search: 0,
                    command: 0,
                    mutation: 0,
                    web: 0,
                    other: tools.length,
                },
                fileTargets: [],
                commandTargets: [],
                searchTargets: [],
                urlTargets: [],
                otherTargets: tools.map((tool) => tool.tool.name),
                errorCount: 0,
                runningCount: 0,
                pendingCount: 0,
            },
        }))

        expect(screen.getByRole('button', { name: /tool activity/i })).toBeInTheDocument()
        expect(screen.getByText('25 actions')).toBeInTheDocument()
        expect(screen.queryByText('Use tool +24')).not.toBeInTheDocument()
        expect(screen.queryByText('Tool 25')).not.toBeInTheDocument()

        fireEvent.click(within(view.container).getByRole('button', { name: /tool activity/i }))

        expect(screen.getAllByText('Tool').length).toBeGreaterThan(0)
        expect(screen.getByText('Tool 1')).toBeInTheDocument()
    })

    it('auto-loads older history after expand when the group is incomplete', async () => {
        const loadOlder = vi.fn()

        function Harness() {
            const loadOlderMessagesPreservingScroll = useCallback(async () => {
                loadOlder()
                return 'terminal-stop' as const
            }, [])

            return (
                <I18nProvider>
                    <HappyChatProvider value={{
                        api: {} as never,
                        sessionId: 'session-1',
                        metadata: { path: 'repo', host: 'local' },
                        terminalToolDisplayMode: 'detailed',
                        showSessionSummaryInChat: false,
                        disabled: false,
                        onRefresh: vi.fn(),
                        hasMoreMessages: true,
                        isSyncingTail: false,
                        isLoadingMoreMessages: false,
                        loadOlderMessagesPreservingScroll,
                    }}>
                        <ToolGroupCard
                            block={makeGroup({
                                id: 'tool-group:bash-1',
                                historyState: 'needs-older-history',
                                needsOlderHistory: true,
                            })}
                            metadata={{ path: 'repo', host: 'local' }}
                        />
                    </HappyChatProvider>
                </I18nProvider>
            )
        }

        const view = render(<Harness />)
        const groupToggle = within(view.container).getByRole('button', { name: /inspect a\.ts/i })

        fireEvent.click(groupToggle)

        await waitFor(() => {
            expect(loadOlder).toHaveBeenCalledTimes(1)
        })
        await waitFor(() => {
            expect(screen.getByText('Earlier tool activity is unavailable.')).toBeInTheDocument()
        })
        await new Promise((resolve) => setTimeout(resolve, 300))
        expect(loadOlder).toHaveBeenCalledTimes(1)
    })

    it('waits for tail synchronization after a transient stop, then retries', async () => {
        const loadOlder = vi.fn()
        let releaseTailSync: (() => void) | null = null

        function Harness() {
            const [isSyncingTail, setIsSyncingTail] = useState(false)
            releaseTailSync = () => setIsSyncingTail(false)

            const loadOlderMessagesPreservingScroll = useCallback(async () => {
                loadOlder()
                if (loadOlder.mock.calls.length === 1) {
                    setIsSyncingTail(true)
                    return 'transient-stop' as const
                }
                return 'terminal-stop' as const
            }, [])

            return (
                <I18nProvider>
                    <HappyChatProvider value={{
                        api: {} as never,
                        sessionId: 'session-1',
                        metadata: { path: 'repo', host: 'local' },
                        terminalToolDisplayMode: 'detailed',
                        showSessionSummaryInChat: false,
                        disabled: false,
                        onRefresh: vi.fn(),
                        hasMoreMessages: true,
                        isSyncingTail,
                        isLoadingMoreMessages: false,
                        loadOlderMessagesPreservingScroll,
                    }}>
                        <ToolGroupCard
                            block={makeGroup({
                                id: 'tool-group:bash-1',
                                historyState: 'needs-older-history',
                                needsOlderHistory: true,
                            })}
                            metadata={{ path: 'repo', host: 'local' }}
                        />
                    </HappyChatProvider>
                </I18nProvider>
            )
        }

        const view = render(<Harness />)
        fireEvent.click(within(view.container).getByRole('button', { name: /inspect a\.ts/i }))

        await waitFor(() => {
            expect(loadOlder).toHaveBeenCalledTimes(1)
        })
        expect(screen.queryByText('Earlier tool activity is unavailable.')).not.toBeInTheDocument()

        await act(async () => {
            releaseTailSync?.()
        })

        await waitFor(() => {
            expect(loadOlder).toHaveBeenCalledTimes(2)
        })
        await waitFor(() => {
            expect(screen.getByText('Earlier tool activity is unavailable.')).toBeInTheDocument()
        })
    })

    it('continues hydrating incomplete history across multiple page loads', async () => {
        let loadCount = 0

        function Harness() {
            const [isLoadingMore, setIsLoadingMore] = useState(false)
            const [hasMore, setHasMore] = useState(true)
            const loadOlderMessagesPreservingScroll = useCallback(() => {
                const shouldContinue = loadCount === 0
                loadCount += 1
                setIsLoadingMore(true)
                return new Promise<OlderHistoryLoadResult>((resolve) => {
                    setTimeout(() => {
                        setIsLoadingMore(false)
                        if (!shouldContinue) {
                            setHasMore(false)
                        }
                        resolve(shouldContinue ? 'loaded' : 'terminal-stop')
                    }, 0)
                })
            }, [])

            return (
                <I18nProvider>
                    <HappyChatProvider value={{
                        api: {} as never,
                        sessionId: 'session-1',
                        metadata: { path: 'repo', host: 'local' },
                        terminalToolDisplayMode: 'detailed',
                        showSessionSummaryInChat: false,
                        disabled: false,
                        onRefresh: vi.fn(),
                        hasMoreMessages: hasMore,
                        isSyncingTail: false,
                        isLoadingMoreMessages: isLoadingMore,
                        loadOlderMessagesPreservingScroll,
                    }}>
                        <ToolGroupCard
                            block={makeGroup({
                                id: 'tool-group:bash-1',
                                historyState: 'needs-older-history',
                                needsOlderHistory: true,
                            })}
                            metadata={{ path: 'repo', host: 'local' }}
                        />
                    </HappyChatProvider>
                </I18nProvider>
            )
        }

        const view = render(<Harness />)
        const groupToggle = within(view.container).getByRole('button', { name: /inspect a\.ts/i })

        fireEvent.click(groupToggle)

        await waitFor(() => {
            expect(loadCount).toBe(2)
        })
        await waitFor(() => {
            expect(screen.getByText('Earlier tool activity is unavailable.')).toBeInTheDocument()
        })
    })

    it('waits for an in-flight thread pagination to finish before retrying hydration', async () => {
        const loadOlder = vi.fn(async () => 'terminal-stop' as const)
        let releaseThreadLoad: (() => void) | null = null

        function Harness() {
            const [hasMore, setHasMore] = useState(true)
            const [isLoadingMore, setIsLoadingMore] = useState(true)

            releaseThreadLoad = () => setIsLoadingMore(false)

            const loadOlderMessagesPreservingScroll = useCallback(async () => {
                loadOlder()
                setHasMore(false)
                return 'terminal-stop' as const
            }, [])

            return (
                <I18nProvider>
                    <HappyChatProvider value={{
                        api: {} as never,
                        sessionId: 'session-1',
                        metadata: { path: 'repo', host: 'local' },
                        terminalToolDisplayMode: 'detailed',
                        showSessionSummaryInChat: false,
                        disabled: false,
                        onRefresh: vi.fn(),
                        hasMoreMessages: hasMore,
                        isSyncingTail: false,
                        isLoadingMoreMessages: isLoadingMore,
                        loadOlderMessagesPreservingScroll,
                    }}>
                        <ToolGroupCard
                            block={makeGroup({
                                id: 'tool-group:bash-1',
                                historyState: 'needs-older-history',
                                needsOlderHistory: true,
                            })}
                            metadata={{ path: 'repo', host: 'local' }}
                        />
                    </HappyChatProvider>
                </I18nProvider>
            )
        }

        const view = render(<Harness />)
        const groupToggle = within(view.container).getByRole('button', { name: /inspect a\.ts/i })

        fireEvent.click(groupToggle)

        expect(loadOlder).not.toHaveBeenCalled()
        expect(screen.queryByText('Earlier tool activity is unavailable.')).not.toBeInTheDocument()

        await act(async () => {
            releaseThreadLoad?.()
        })

        await waitFor(() => {
            expect(loadOlder).toHaveBeenCalledTimes(1)
        })
        await waitFor(() => {
            expect(screen.getByText('Earlier tool activity is unavailable.')).toBeInTheDocument()
        })
    })
})

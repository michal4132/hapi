import type { ReactNode } from 'react'
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ToolCallBlock } from '@/chat/types'
import type { ToolGroupBlock } from '@/chat/toolGroups'
import { ToolCard } from '@/components/ToolCard/ToolCard'
import { ToolGroupCard } from '@/components/ToolCard/ToolGroupCard'
import { I18nProvider } from '@/lib/i18n-context'
import { HappyChatProvider, type HappyChatContextValue } from './context'
import { GeneratedImageCard } from './messages/ToolMessage'
import { CompactSummaryCard } from './messages/SystemMessage'
import { useChatCardExpansion } from './cardExpansion'

vi.mock('./messages/MessageTimestamp', () => ({ MessageTimestamp: () => <time>12:00</time> }))
vi.mock('@/hooks/usePlatform', () => ({ usePlatform: () => ({ haptic: { notification: vi.fn(), selection: vi.fn() } }) }))

const context: HappyChatContextValue = {
    api: { getGeneratedImageBlob: vi.fn(async () => new Blob(['image'], { type: 'image/png' })) } as unknown as HappyChatContextValue['api'],
    sessionId: 'one', metadata: null, terminalToolDisplayMode: 'compact',
    showSessionSummaryInChat: false, disabled: false, onRefresh: () => {},
    hasMoreMessages: false, isSyncingTail: false, isLoadingMoreMessages: false,
    loadOlderMessagesPreservingScroll: async () => 'terminal-stop',
}

function Chat({ children, sessionId = 'one', mode = 'compact' }: {
    children: ReactNode; sessionId?: string; mode?: 'compact' | 'detailed'
}) {
    return <I18nProvider><HappyChatProvider value={{ ...context, sessionId, terminalToolDisplayMode: mode }}>
        {children}
    </HappyChatProvider></I18nProvider>
}

function command(id: string): ToolCallBlock {
    return {
        kind: 'tool-call', id, localId: null, createdAt: 1, children: [],
        tool: { id, name: 'CodexBash', state: 'completed', input: { command: `echo ${id}` },
            result: { stdout: `${id} output` }, description: null,
            createdAt: 1, startedAt: 1, completedAt: 2, execStartedAt: null, execCompletedAt: null },
    }
}

function Tool({ block, mode = 'compact' }: { block: ToolCallBlock; mode?: 'compact' | 'detailed' }) {
    return <ToolCard api={context.api} sessionId="one" metadata={null} terminalToolDisplayMode={mode}
        disabled={false} onDone={() => {}} block={block} />
}

const image = <GeneratedImageCard block={{ kind: 'generated-image', id: 'image', localId: null,
    createdAt: 1, imageId: 'image', fileName: 'preview.png', mimeType: 'image/png' }} />

function headers(container: HTMLElement): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll('[data-tool-card] > div:first-child > button[aria-expanded], [data-chat-card] > button[aria-expanded]'))
}

describe('one expanded chat card', () => {
    it('requires an explicit expansion provider', () => {
        expect(() => renderHook(() => useChatCardExpansion('standalone')))
            .toThrow('useChatCardExpansion requires ChatCardExpansionProvider')
    })

    it('switches cards without losing focus, and permits closing the last one', () => {
        const { container } = render(<Chat><Tool block={command('first')} /><Tool block={command('second')} /></Chat>)
        const [first, second] = headers(container)
        fireEvent.click(first)
        expect(first).toHaveAttribute('aria-expanded', 'true')
        second.focus()
        fireEvent.click(second)
        expect(first).toHaveAttribute('aria-expanded', 'false')
        expect(second).toHaveAttribute('aria-expanded', 'true')
        expect(second).toHaveFocus()
        expect(screen.queryByText('first output')).toBeNull()
        expect(screen.getByText('second output')).toBeVisible()
        fireEvent.click(second)
        expect(headers(container).every(header => header.getAttribute('aria-expanded') === 'false')).toBe(true)
    })

    it('shares selection between tools, groups, images, files, and context summaries', () => {
        const tool = command('nested')
        const group: ToolGroupBlock = {
            kind: 'tool-group', id: 'group', createdAt: 1, firstToolId: tool.id, lastToolId: tool.id,
            tools: [tool], defaultOpen: false, historyState: 'complete', needsOlderHistory: false,
            summary: { totalTools: 1, countsByKind: { command: 1, read: 0, search: 0, mutation: 0, web: 0, other: 0 },
                fileTargets: [], commandTargets: ['echo nested'], searchTargets: [], urlTargets: [], otherTargets: [],
                errorCount: 0, runningCount: 0, pendingCount: 0 },
        }
        const { container } = render(<Chat><Tool block={command('first')} />
            <ToolGroupCard block={group} metadata={null} />{image}
            <GeneratedImageCard block={{ kind: 'generated-image', id: 'file', localId: null,
                createdAt: 1, imageId: 'file', fileName: 'export.zip', mimeType: 'application/zip' }} />
            <CompactSummaryCard messageId="summary" delta={null} text="Saved context" />
        </Chat>)
        const toggles = headers(container)
        expect(toggles).toHaveLength(5)
        for (const toggle of toggles) {
            fireEvent.click(toggle)
            expect(toggles.filter(header => header.getAttribute('aria-expanded') === 'true')).toEqual([toggle])
        }
        expect(screen.getByText('Saved context')).toBeVisible()
        expect(screen.queryByRole('img')).toBeNull()
        expect(screen.queryByText('nested output')).toBeNull()
    })

    it('keeps the parent open while switching between file diffs and execution details', () => {
        const patch = command('patch')
        patch.tool = { ...patch.tool, name: 'CodexPatch', input: { changes: {
            '/repo/one.ts': { type: 'update', unified_diff: '@@ -1 +1 @@\n-old\n+new' },
            '/repo/two.ts': { type: 'update', unified_diff: '@@ -1 +1 @@\n-before\n+after' },
        } }, result: { success: true } }
        const { container } = render(<Chat><Tool block={patch} /><Tool block={command('other')} /></Chat>)
        const [first, second] = headers(container)
        fireEvent.click(first)
        const files = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-patch-file] button[aria-expanded]'))
        expect(files).toHaveLength(2)
        fireEvent.click(files[0])
        expect(files[0]).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(files[1])
        expect(first).toHaveAttribute('aria-expanded', 'true')
        expect(files[0]).toHaveAttribute('aria-expanded', 'false')
        expect(files[1]).toHaveAttribute('aria-expanded', 'true')
        const execution = container.querySelector<HTMLDetailsElement>('[data-tool-expanded] > details')!
        fireEvent.click(execution.querySelector('summary')!)
        expect(execution.open).toBe(true)
        expect(files.every(file => file.getAttribute('aria-expanded') === 'false')).toBe(true)
        expect(first).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(files[0])
        expect(execution.open).toBe(false)
        expect(files[0]).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(second)
        expect(first).toHaveAttribute('aria-expanded', 'false')
        expect(container.querySelector('[data-patch-file]')).toBeNull()
    })

    it('keeps related command and output readable together while other cards remain exclusive', () => {
        const block = command('terminal')
        block.tool.input = { command: Array.from({ length: 10 }, (_, i) => `echo line-${i}`).join('\n') }
        const output = Array.from({ length: 20 }, (_, i) => `output ${i}`).join('\n')
        block.tool.result = { stdout: output, stderr: 'error\nmore errors' }
        const view = () => <Chat><Tool block={block} /><Tool block={command('other')} /></Chat>
        const { container, rerender } = render(view())
        const [parent, other] = headers(container)
        fireEvent.click(parent)
        const stdout = screen.getByRole('button', { name: 'Show full output (stdout)' })
        const fullCommand = screen.getByRole('button', { name: 'Show full command' })
        fireEvent.click(fullCommand)
        expect(fullCommand).toHaveAttribute('aria-expanded', 'true')
        expect(container.querySelector('[data-tool-output="stdout"] pre')).toBeVisible()
        expect(container.querySelector('[data-tool-output="stderr"] pre')).toBeVisible()
        fireEvent.click(stdout)
        expect(fullCommand).toHaveAttribute('aria-expanded', 'true')
        expect(stdout).toHaveAttribute('aria-expanded', 'true')
        block.tool = { ...block.tool, result: { stdout: output + '\nnew output', stderr: 'error\nmore errors' } }
        rerender(view())
        expect(stdout).toHaveAttribute('aria-expanded', 'true')
        expect(fullCommand).toHaveAttribute('aria-expanded', 'true')
        expect(container.querySelector('[data-tool-output="stdout"] pre')?.textContent).toBe(output + '\nnew output')
        const execution = container.querySelector<HTMLDetailsElement>('[data-tool-expanded] > details')!
        fireEvent.click(execution.querySelector('summary')!)
        expect(execution.open).toBe(true)
        expect(fullCommand).toHaveAttribute('aria-expanded', 'true')
        expect(stdout).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(stdout)
        expect(execution.open).toBe(true)
        expect(stdout).toHaveAttribute('aria-expanded', 'false')
        expect(fullCommand).toHaveAttribute('aria-expanded', 'true')
        expect(parent).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(other)
        expect(parent).toHaveAttribute('aria-expanded', 'false')
    })

    it('retains selection through streaming, history prepends, and recycled rows', () => {
        const first = command('first')
        first.tool.state = 'running'
        const second = command('second')
        const view = (showFirst = true) => <Chat>
            <Tool key="older" block={command('older')} />
            {showFirst ? <Tool key="first" block={first} /> : null}
            <Tool key="second" block={second} />
        </Chat>
        const { container, rerender } = render(<Chat><Tool key="first" block={first} /><Tool key="second" block={second} /></Chat>)
        fireEvent.click(headers(container)[0])
        first.tool = { ...first.tool, result: { stdout: 'live update' } }
        rerender(view())
        expect(headers(container).map(header => header.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false'])
        expect(screen.getByText('live update')).toBeVisible()
        rerender(view(false))
        rerender(view())
        expect(headers(container)[1]).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(headers(container)[2])
        rerender(view(false))
        rerender(view())
        expect(headers(container).map(header => header.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'true'])
    })

    it('keeps the agent card open while its trace and execution details replace each other', () => {
        const agent = command('agent')
        agent.tool = { ...agent.tool, name: 'CodexAgent', input: {}, result: {} }
        agent.children = [command('trace-first'), command('trace-second')]
        const { container } = render(<Chat><Tool block={agent} /></Chat>)
        const [parent] = headers(container)
        fireEvent.click(parent)
        const trace = screen.getByRole('button', { name: /Trace \(/ })
        expect(trace).toHaveAttribute('aria-expanded', 'true')
        const children = Array.from(trace.parentElement!.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]'))
        expect(children).toHaveLength(2)
        fireEvent.click(children[0])
        fireEvent.click(children[1])
        expect(children[0]).toHaveAttribute('aria-expanded', 'false')
        expect(children[1]).toHaveAttribute('aria-expanded', 'true')
        const execution = container.querySelector<HTMLDetailsElement>('[data-tool-expanded] > details')!
        fireEvent.click(execution.querySelector('summary')!)
        expect(trace).toHaveAttribute('aria-expanded', 'false')
        expect(execution.open).toBe(true)
        expect(parent).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(trace)
        expect(execution.open).toBe(false)
        expect(trace).toHaveAttribute('aria-expanded', 'true')
        expect(parent).toHaveAttribute('aria-expanded', 'true')
    })

    it('resets selection when switching sessions, including matching tool IDs', () => {
        const view = (sessionId: string) => <Chat sessionId={sessionId}><Tool block={command('same-id')} /></Chat>
        const { container, rerender } = render(view('one'))
        fireEvent.click(headers(container)[0])
        rerender(view('two'))
        expect(headers(container)[0]).toHaveAttribute('aria-expanded', 'false')
        rerender(view('one'))
        expect(headers(container)[0]).toHaveAttribute('aria-expanded', 'false')
    })

    it('allows only one initial default and never reopens a closed card when more history mounts', () => {
        const view = (more = false) => <Chat mode="detailed">
            <Tool key="first" block={command('first')} mode="detailed" />
            <Tool key="second" block={command('second')} mode="detailed" />{image}
            {more ? <Tool key="third" block={command('third')} mode="detailed" /> : null}
        </Chat>
        const { container, rerender } = render(view())
        expect(headers(container).filter(header => header.getAttribute('aria-expanded') === 'true')).toHaveLength(1)
        fireEvent.click(headers(container)[0])
        rerender(view(true))
        expect(headers(container).every(header => header.getAttribute('aria-expanded') === 'false')).toBe(true)
    })

    it.each(['AskUserQuestion', 'ask_user_question', 'CursorAskQuestion', 'request_user_input'])(
        'shows only interactive questions while %s is pending, then shows the answered summary', name => {
            const question = command(`question-${name}`)
            question.tool = {
                ...question.tool, name, state: 'pending', result: undefined,
                input: { questions: [
                    { id: '0', question: 'Which storage?', options: [{ label: 'Use cache' }, { label: 'Use disk' }] },
                    { id: '1', question: 'Which output?', options: [{ label: 'JSON' }, { label: 'Text' }] },
                ] },
                permission: { id: 'permission', status: 'pending' },
            }
            const { rerender } = render(<Chat><Tool block={question} /></Chat>)
            expect(screen.getAllByText('Which storage?')).toHaveLength(1)
            expect(screen.getAllByText('Use cache')).toHaveLength(1)
            expect(screen.queryByText('Which output?')).toBeNull()

            const role = 'radio'
            fireEvent.click(screen.getByRole(role, { name: /Use cache/ }))
            fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
            expect(screen.queryByText('Which storage?')).toBeNull()
            expect(screen.getAllByText('Which output?')).toHaveLength(1)
            expect(screen.getAllByText('JSON')).toHaveLength(1)

            const completed: ToolCallBlock = {
                ...question,
                tool: { ...question.tool, state: 'completed', permission: {
                    id: 'permission', status: 'approved', answers: { '0': ['Use cache'], '1': ['JSON'] },
                } },
            }
            rerender(<Chat><Tool block={completed} /></Chat>)
            expect(screen.getByText('Which storage?')).toBeVisible()
            expect(screen.getByText('Which output?')).toBeVisible()
            expect(screen.queryByRole(role, { name: /Use cache/ })).toBeNull()
            expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull()
        },
    )

    it('collapses pending questions while preserving their unfinished answers', () => {
        const question = command('question')
        question.tool = { ...question.tool, name: 'request_user_input', state: 'pending', result: undefined,
            input: { questions: [{ id: 'answer', question: 'What should change?', options: [] }] },
            permission: { id: 'permission', status: 'pending' } }
        const { container } = render(<Chat><Tool block={question} /><Tool block={command('other')} /></Chat>)
        const [first, second] = headers(container)
        expect(first).toHaveAttribute('aria-expanded', 'true')
        const input = screen.getByRole('textbox')
        fireEvent.change(input, { target: { value: 'Keep this draft' } })
        fireEvent.click(second)
        expect(first).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByRole('textbox')).toBeNull()
        expect(input).toHaveValue('Keep this draft')
        fireEvent.click(first)
        expect(screen.getByRole('textbox')).toHaveValue('Keep this draft')
        expect(within(second.closest('[data-tool-card]') as HTMLElement).queryByText('other output')).toBeNull()
    })
})

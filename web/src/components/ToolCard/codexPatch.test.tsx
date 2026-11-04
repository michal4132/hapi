import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ApiClient } from '@/api/client'
import type { ToolCallBlock } from '@/chat/types'
import { ChatCardExpansionProvider } from '@/components/AssistantChat/cardExpansion'
import { ToolCard } from '@/components/ToolCard/ToolCard'
import { I18nProvider } from '@/lib/i18n-context'

const diff = '@@ -1 +1 @@\n-const retries = 2;\n+const retries = 3;\n'
const path = '/workspace/client/retry.ts'

function patchCard(changes: unknown) {
    const block: ToolCallBlock = {
        kind: 'tool-call', id: 'patch', localId: null, createdAt: 1, children: [],
        tool: {
            name: 'CodexPatch', id: 'patch', input: { changes }, state: 'completed',
            createdAt: 1, startedAt: 1, completedAt: 2, execStartedAt: null, execCompletedAt: null, description: null,
        },
    }
    return (
        <I18nProvider><ChatCardExpansionProvider><ToolCard api={{} as ApiClient} sessionId="session" metadata={null}
            terminalToolDisplayMode="detailed" disabled={false} onDone={() => {}} block={block} /></ChatCardExpansionProvider></I18nProvider>
    )
}

function renderPatch(changes: unknown) {
    return render(patchCard(changes))
}

function openFile(path: string) {
    const button = screen.getByRole('button', { name: path })
    fireEvent.click(button)
    return within(button.closest<HTMLElement>('[data-patch-file]')!)
}

describe('CodexPatch', () => {
    it.each([
        { [path]: { type: 'update', unified_diff: diff } },
        [{ path, kind: { type: 'update', move_path: null }, diff }],
    ])('shows the recorded hunk under its file', (changes) => {
        renderPatch(changes)
        const file = openFile(path)
        expect(file.getByText('-const retries = 2;').parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
        expect(file.getByText('+const retries = 3;').parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
    })

    it('keeps files with the same basename separate and renders additions as literal file contents', () => {
        renderPatch({
            'a/index.ts': { type: 'update', unified_diff: diff },
            'b/index.ts': { type: 'update', unified_diff: '@@ -7 +7 @@\n--- marker\n+++ marker' },
            'c/index.ts': { kind: { type: 'add' }, diff: 'literal content' },
        })
        const other = openFile('b/index.ts')
        expect(other.queryByText('-const retries = 2;')).toBeNull()
        expect(other.getByText('--- marker').parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
        expect(other.getByText('+++ marker').parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
        expect(openFile('c/index.ts').getByText('+literal content')).toBeVisible()
    })

    it('opens each recorded edit to the same file independently, in source order', () => {
        const later = '@@ -8 +8 @@\n-before\n+after'
        const changes = [{ filePath: path, diff }, { file_path: 'other.ts' }, { file: path, diff: later }]
        const { rerender } = renderPatch(changes)
        expect(screen.getByRole('heading', { name: 'Changed 2 files' })).toBeVisible()
        const [first, second] = screen.getAllByRole('button', { name: path })
        fireEvent.click(first)
        expect(screen.getByText('+const retries = 3;')).toBeVisible()
        expect(screen.queryByText('+after')).toBeNull()
        fireEvent.click(second)
        expect(first).toHaveAttribute('aria-expanded', 'false')
        expect(second).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('+after')).toBeVisible()
        expect(screen.queryByText('+const retries = 3;')).toBeNull()

        rerender(patchCard([{ path: 'earlier.ts' }, ...changes]))
        expect(screen.getAllByRole('button', { name: path })[1]).toBe(second)
        expect(second).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('+after')).toBeVisible()
    })

    it('opens path-only details when no diff was supplied', () => {
        renderPatch({ [path]: { type: 'update' } })
        const file = openFile(path)
        expect(file.getByText('No diff was recorded for this file.')).toBeVisible()
        expect(file.queryByRole('button', { name: 'Copy' })).toBeNull()
    })
})

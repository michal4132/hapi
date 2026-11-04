import type { ReactElement } from 'react'
import { ChatCardExpansionProvider } from '@/components/AssistantChat/cardExpansion'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ApiClient } from '@/api/client'
import type { ToolCallBlock } from '@/chat/types'
import { ToolCard } from '@/components/ToolCard/ToolCard'
import { I18nProvider } from '@/lib/i18n-context'

const block: ToolCallBlock = {
    kind: 'tool-call', id: 'codex-diff-1', localId: null, createdAt: 1_000,
    tool: {
        id: 'codex-diff-1', name: 'CodexDiff', state: 'completed',
        input: { unified_diff: 'diff --git a/example.ts b/example.ts\n--- a/example.ts\n+++ b/example.ts\n@@ -1 +1 @@\n-before\n+after' },
        createdAt: 1_000, startedAt: 1_000, completedAt: 1_100, execStartedAt: null, execCompletedAt: null, description: null,
    }, children: [],
}

describe('ToolCard CodexDiff inline interactions', () => {
    it.each(['array', 'record'])('shows filenames instead of list indexes for %s patch changes', shape => {
        const entries = ['first.ts', 'second.ts', 'third.ts', 'fourth.ts', 'fifth.ts'].map(file => ({
            path: `/repo/${file}`, kind: { type: 'update' }, diff: '@@ -1 +1 @@\n-old\n+new',
        }))
        const patch = { ...block, tool: { ...block.tool, name: 'CodexPatch', input: {
            changes: shape === 'array' ? entries : Object.fromEntries(entries.map(entry => [entry.path, entry])),
        } } }
        renderWithExpansion(<I18nProvider><ToolCard api={{} as ApiClient} sessionId="session-1" metadata={null}
            terminalToolDisplayMode="compact" disabled={false} onDone={() => {}} block={patch} /></I18nProvider>)

        const title = screen.getByRole('heading', { name: 'Changed 5 files' })
        expect(screen.getByText('first.ts')).toBeVisible()
        fireEvent.click(title.closest('button')!)
        for (const entry of entries) {
            expect(screen.getByRole('button', { name: entry.path })).toBeVisible()
            expect(screen.getByRole('button', { name: entry.path })).toHaveAttribute('aria-expanded', 'false')
        }
        expect(screen.queryByText('-old', { selector: 'code' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: '/repo/first.ts' }))
        expect(screen.getByText('-old', { selector: 'code' })).toBeVisible()
        expect(screen.getByText('+new', { selector: 'code' })).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: '/repo/second.ts' }))
        expect(screen.getAllByText('+new', { selector: 'code' })).toHaveLength(1)
        expect(screen.getByRole('button', { name: '/repo/first.ts' })).toHaveAttribute('aria-expanded', 'false')
        expect(screen.getByRole('button', { name: '/repo/second.ts' })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.queryByText(/^0(?: \(\+4\))?$/)).toBeNull()
    })

    it.each([
        ['pending', 'Change 1 file'],
        ['running', 'Changing 1 file'],
        ['completed', 'Changed 1 file'],
        ['error', 'Change 1 file'],
    ] as const)('describes the patch action accurately when %s', (state, title) => {
        const patch = { ...block, tool: { ...block.tool, name: 'CodexPatch', state, input: {
            changes: [{ path: '/repo/first.ts', kind: { type: 'update' } }],
        } } }
        renderWithExpansion(<I18nProvider><ToolCard api={{} as ApiClient} sessionId="session-1" metadata={null}
            terminalToolDisplayMode="compact" disabled={false} onDone={() => {}} block={patch} /></I18nProvider>)
        expect(screen.getByRole('heading', { name: title })).toBeVisible()
    })

    it('keeps an expanded CodexDiff and its wrap controls inline', () => {
        const { container } = renderWithExpansion(
            <I18nProvider><ToolCard api={{} as ApiClient} sessionId="session-1" metadata={null} terminalToolDisplayMode="detailed" disabled={false} onDone={() => {}} block={block} /></I18nProvider>
        )

        expect(container.querySelectorAll('[role="button"] button')).toHaveLength(0)
        const wrapToggle = container.querySelector('[data-hapi-code-wrap-toggle="true"]')!
        fireEvent.click(wrapToggle)
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.queryByRole('button', { name: 'Open diff preview' })).toBeNull()
        expect(screen.getByText('-before')).toBeVisible()
        expect(screen.getByText('+after')).toBeVisible()
    })

    it('preserves file boundaries, hunk offsets, and source lines resembling patch headers', () => {
        const diff = [
            'diff --git a/first.ts b/first.ts', '--- a/first.ts', '+++ b/first.ts',
            '@@ -12 +20 @@', '--- old source', '+++ new source',
            '@@ -100 +108 @@', '-old tail', '+new tail', '\\ No newline at end of file',
            'diff --git a/second.ts b/second.ts', '--- a/second.ts', '+++ b/second.ts',
            '@@ -50 +70 @@', '-second old', '+second new',
        ].join('\n')
        const changed = { ...block, tool: { ...block.tool, input: { unified_diff: diff } } }
        renderWithExpansion(<I18nProvider><ToolCard api={{} as ApiClient} sessionId="session-1" metadata={null}
            terminalToolDisplayMode="detailed" disabled={false} onDone={() => {}} block={changed} /></I18nProvider>)

        for (const header of ['diff --git a/first.ts b/first.ts', '+++ b/first.ts', 'diff --git a/second.ts b/second.ts', '+++ b/second.ts']) {
            expect(screen.getByText(header, { selector: 'code' })).toBeVisible()
        }
        for (const [text, oldNumber, newNumber] of [
            ['--- old source', '12', ''], ['+++ new source', '', '20'],
            ['-old tail', '100', ''], ['+new tail', '', '108'],
            ['-second old', '50', ''], ['+second new', '', '70'],
            ['\\ No newline at end of file', '', ''],
        ]) {
            const row = screen.getByText(text, { selector: 'code' }).parentElement!
            expect(Array.from(row.querySelectorAll('span')).map(span => span.textContent)).toEqual([oldNumber, newNumber])
        }
        expect(screen.getByText('--- old source').parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
        expect(screen.getByText('+++ new source').parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
    })
})

function renderWithExpansion(ui: ReactElement) {
    return render(ui, { wrapper: ChatCardExpansionProvider })
}

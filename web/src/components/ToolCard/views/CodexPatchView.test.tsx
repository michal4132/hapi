import { getToolTimingDetails } from '../toolTiming'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ToolCallBlock } from '@/chat/types'
import { I18nProvider } from '@/lib/i18n-context'
import { safeCopyToClipboard } from '@/lib/clipboard'
import { ToolExpandedContent } from '../ToolCard'

vi.mock('@/lib/clipboard', () => ({ safeCopyToClipboard: vi.fn().mockResolvedValue(undefined) }))

function renderPatch(input: unknown, result: unknown = { success: true }) {
    const block: ToolCallBlock = {
        kind: 'tool-call', id: 'patch', localId: null, createdAt: 1, children: [],
        tool: { id: 'patch', name: 'CodexPatch', input, result, state: 'completed',
            createdAt: 1, startedAt: 1, completedAt: 2, execStartedAt: null, execCompletedAt: null, description: null },
    }
    return render(<I18nProvider><ToolExpandedContent block={block} metadata={null} timing={getToolTimingDetails(block.tool, Date.now())} /></I18nProvider>)
}

beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
})

describe('inline recorded patch diffs', () => {
    it('shows every hunk with original offsets, accurate counts, wrapping, and complete copying', async () => {
        const diff = '@@ -12,2 +20,2 @@\n context\n-old\n+new\n@@ -100 +108 @@\n-old tail\n+new tail\n\\ No newline at end of file'
        const { container } = renderPatch({ changes: [{ path: '/repo/example.ts', kind: { type: 'update' }, diff }] })
        const file = within(container.querySelector<HTMLElement>('[data-patch-file]')!)
        expect(screen.getByRole('button', { name: '/repo/example.ts' })).toHaveAttribute('aria-expanded', 'false')
        expect(container.querySelector('[data-patch-file] code')).toBeNull()
        expect(screen.getByText('+2')).toBeVisible()
        expect(screen.getByText('−2')).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: '/repo/example.ts' }))
        const line = screen.getByText('+new', { selector: 'code' })
        expect(Array.from(line.parentElement!.querySelectorAll('span')).map(node => node.textContent)).toEqual(['', '21'])
        const tail = screen.getByText('-old tail', { selector: 'code' })
        expect(Array.from(tail.parentElement!.querySelectorAll('span')).map(node => node.textContent)).toEqual(['100', ''])
        fireEvent.click(file.getByRole('button', { name: 'Enable word wrap' }))
        expect(line).toHaveClass('whitespace-pre-wrap')
        fireEvent.click(file.getByRole('button', { name: 'Copy' }))
        await waitFor(() => expect(safeCopyToClipboard).toHaveBeenCalledWith(diff))
        expect(screen.getByText('+new tail', { selector: 'code' })).toBeVisible()
        expect(screen.queryByText('(no output)')).toBeNull()
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(container.querySelector('button button')).toBeNull()
    })

    it('renders added and deleted file diffs one at a time', () => {
        renderPatch({ changes: [
            { path: '/repo/new.ts', kind: { type: 'add' }, diff: 'created\n\n' },
            { path: '/repo/removed.ts', kind: { type: 'delete' }, diff: 'removed\n' },
        ] })
        expect(screen.getByRole('button', { name: '/repo/new.ts' })).toHaveAttribute('aria-expanded', 'false')
        expect(screen.getByRole('button', { name: '/repo/removed.ts' })).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('+created', { selector: 'code' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: '/repo/new.ts' }))
        expect(screen.getByText('+created', { selector: 'code' }).parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
        expect(screen.queryByText('-removed', { selector: 'code' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: '/repo/removed.ts' }))
        expect(screen.getByText('-removed', { selector: 'code' }).parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
        expect(screen.queryByText('+created', { selector: 'code' })).toBeNull()
        expect(screen.getByRole('button', { name: '/repo/new.ts' })).toHaveAttribute('aria-expanded', 'false')
        fireEvent.click(screen.getByRole('button', { name: '/repo/new.ts' }))
        expect(screen.getByText('+created', { selector: 'code' })).toBeVisible()
        expect(screen.queryByText('-removed', { selector: 'code' })).toBeNull()
        expect(screen.getByRole('button', { name: '/repo/removed.ts' })).toHaveAttribute('aria-expanded', 'false')
    })

    it('labels unavailable diffs without inventing contents and preserves failure details', () => {
        renderPatch({ changes: { 'missing.ts': { kind: 'update' } } }, { error: 'Patch could not be applied' })
        fireEvent.click(screen.getByRole('button', { name: 'missing.ts' }))
        expect(screen.getByText('No diff was recorded for this file.')).toBeVisible()
        expect(screen.getByText('Patch could not be applied')).toBeVisible()
        const file = screen.getByRole('button', { name: 'missing.ts' }).closest('[data-patch-file]')! as HTMLElement
        expect(within(file).queryByRole('button', { name: 'Copy' })).toBeNull()
        expect(file.querySelector('code')).toBeNull()
    })
})

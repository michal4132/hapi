import { getToolTimingDetails } from './toolTiming'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ToolCallBlock } from '@/chat/types'
import { I18nProvider } from '@/lib/i18n-context'
import { ToolExpandedContent } from './ToolCard'
import { TerminalContent } from './TerminalContent'
import { terminalOutput } from './toolResultData'
import { safeCopyToClipboard } from '@/lib/clipboard'

vi.mock('@/lib/clipboard', () => ({ safeCopyToClipboard: vi.fn().mockResolvedValue(undefined) }))

const block: ToolCallBlock = {
    kind: 'tool-call', id: 'terminal', localId: null, createdAt: 1, children: [],
    tool: {
        id: 'terminal', name: 'CodexBash', state: 'completed',
        input: { command: ['/bin/bash', '-lc', 'echo hello'] },
        result: { stdout: 'hello\nsecond line', stderr: 'a warning', exit_code: 0 },
        createdAt: 1, startedAt: 1, completedAt: 1001,
        execStartedAt: null, execCompletedAt: null, description: null,
    },
}

describe('inline terminal content', () => {
    beforeEach(() => localStorage.clear())

    it('keeps command, both output streams, and timing accessible without a dialog', () => {
        const { container } = render(<I18nProvider><ToolExpandedContent block={block} metadata={null} timing={getToolTimingDetails(block.tool, Date.now())} /></I18nProvider>)
        expect(screen.getByText('echo hello')).toBeVisible()
        const stdout = container.querySelector('[data-tool-output="stdout"]')!
        expect(stdout.querySelectorAll('pre')).toHaveLength(1)
        expect(stdout.querySelector('pre')?.textContent).toBe('hello\nsecond line')
        expect(screen.getByText('a warning')).toBeVisible()
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.queryByText('Command')).toBeNull()
        expect(screen.queryByText('Output')).toBeNull()
        expect(screen.queryByRole('button', { name: /Show full output/ })).toBeNull()
        const timing = screen.getByText('Execution details').closest('details')!
        expect(timing.open).toBe(false)
        fireEvent.click(screen.getByText('Execution details'))
        expect(screen.getByText('Duration')).toBeVisible()
        expect(stdout.querySelector('pre')?.textContent).toBe('hello\nsecond line')
        expect(screen.getByText('a warning')).toBeVisible()
        expect(container.querySelectorAll('button button')).toHaveLength(0)
    })

    it('expands a long command inline and copies the complete command from its preview', async () => {
        const command = Array.from({ length: 12 }, (_, index) => `echo line-${index}`).join('\n')
        const commandBlock = { ...block, tool: { ...block.tool, input: { command }, result: null } }
        const { container } = render(<I18nProvider><TerminalContent block={commandBlock} /></I18nProvider>)
        const preview = container.querySelector('pre')!.parentElement!
        expect(preview).toHaveStyle({ maxHeight: '4lh' })
        expect(preview.textContent).toBe(command)

        fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
        await waitFor(() => expect(safeCopyToClipboard).toHaveBeenCalledWith(command))

        fireEvent.click(screen.getByRole('button', { name: 'Show full command', expanded: false }))
        expect(preview.style.maxHeight).toBe('')
        expect(preview.textContent).toBe(command)
        expect(screen.queryByRole('dialog')).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Show less', expanded: true }))
        expect(preview).toHaveStyle({ maxHeight: '4lh' })
    })

    it('preserves output indentation and blank lines across wrapping and updates', () => {
        const text = '\nfirst\n\n    indented\nlast\n'
        const outputBlock = { ...block, tool: { ...block.tool, result: { stdout: text, exit_code: 0 } } }
        const { container, rerender } = render(<I18nProvider><TerminalContent block={outputBlock} /></I18nProvider>)
        const stdout = container.querySelector('[data-tool-output="stdout"]')!
        const pre = stdout.querySelector('pre')!
        expect(pre.textContent).toBe(text)
        expect(pre).toHaveStyle({ whiteSpace: 'pre', wordBreak: 'normal', overflowWrap: 'normal' })
        const wrap = stdout.querySelector('button[aria-pressed]')!
        fireEvent.click(wrap)
        expect(wrap).toHaveAttribute('aria-pressed', 'true')
        expect(pre).toHaveStyle({ whiteSpace: 'pre-wrap' })
        expect(pre.textContent).toBe(text)

        const nextText = text + 'new output'
        rerender(<I18nProvider><TerminalContent block={{ ...outputBlock, tool: { ...outputBlock.tool, result: { stdout: nextText, exit_code: 0 } } }} /></I18nProvider>)
        expect(stdout.querySelector('pre')?.textContent).toBe(nextText)
        expect(stdout.querySelector('pre')).toHaveStyle({ whiteSpace: 'pre-wrap' })
    })

    it.each([false, true])('previews the latest twelve lines, copies all output, and preserves expansion through streaming (trailing newline: %s)', async trailingNewline => {
        const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`)
        const text = lines.join('\n') + (trailingNewline ? '\n' : '')
        const renderOutput = (stdout: string) => <I18nProvider><TerminalContent block={{ ...block,
            tool: { ...block.tool, result: { stdout }, state: 'running' } }} /></I18nProvider>
        const { container, rerender } = render(renderOutput(text))
        const output = container.querySelector<HTMLElement>('[data-tool-output="stdout"]')!
        const pre = output.querySelector('pre')!
        expect(pre.textContent).toBe(lines.slice(-12).join('\n') + (trailingNewline ? '\n' : ''))
        expect(pre.parentElement).toHaveStyle({ maxHeight: '12lh' })
        const buttons = output.querySelectorAll('button')
        fireEvent.click(Array.from(buttons).find(button => button.getAttribute('aria-label') === 'Copy')!)
        await waitFor(() => expect(safeCopyToClipboard).toHaveBeenCalledWith(text))
        const toggle = screen.getByRole('button', { name: 'Show full output (stdout)' })
        toggle.focus()
        fireEvent.click(toggle)
        expect(toggle).toHaveFocus()
        expect(pre.textContent).toBe(text)
        expect(pre.parentElement!.style.maxHeight).toBe('')
        const nextLines = [...lines, 'line 21', 'line 22']
        const nextText = nextLines.join('\n') + '\n'
        rerender(renderOutput(nextText))
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(pre.textContent).toBe(nextText)
        fireEvent.click(toggle)
        expect(pre.textContent).toBe(nextLines.slice(-12).join('\n') + '\n')
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        rerender(renderOutput(nextText + 'line 23\n'))
        expect(pre.textContent).toBe([...nextLines, 'line 23'].slice(-12).join('\n') + '\n')
    })

    it.each(['\n', '\n\n', '\nhello\n', 'hello\n\n', '\n'.repeat(12)])('keeps short blank output intact (%j)', stdout => {
        const { container } = render(<I18nProvider><TerminalContent block={{ ...block, tool: { ...block.tool, result: { stdout } } }} /></I18nProvider>)
        expect(container.querySelector('[data-tool-output="stdout"] pre')?.textContent).toBe(stdout)
        expect(screen.queryByRole('button', { name: /Show full output/ })).toBeNull()
    })

    it('preserves legacy and unknown result content without truncation', () => {
        const legacy = 'Exit code: 1\nWall time: 1s\nOutput:\n' + 'long output\n'.repeat(100)
        expect(terminalOutput(legacy).streams[0].text).toBe(legacy)
        expect(terminalOutput({ status: 'error', error: 'Permission denied' }).streams[0].text).toBe('Permission denied')
        expect(terminalOutput({ unexpected: 'keep me' }).streams[0].text).toContain('keep me')
        expect(terminalOutput({ stdout: '', stderr: 'error', exit_code: 2 })).toEqual({
            streams: [{ name: 'stderr', text: 'error' }], exitCode: 2,
        })
    })
})

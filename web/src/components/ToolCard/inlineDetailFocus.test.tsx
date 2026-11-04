import type { ReactElement } from 'react'
import { ChatCardExpansionProvider } from '@/components/AssistantChat/cardExpansion'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ApiClient } from '@/api/client'
import type { ToolCallBlock } from '@/chat/types'
import { ToolCard } from '@/components/ToolCard/ToolCard'
import { I18nProvider } from '@/lib/i18n-context'

const block: ToolCallBlock = {
    kind: 'tool-call', id: 'bash-1', localId: null, createdAt: 1_000,
    tool: {
        id: 'bash-1', name: 'Bash', state: 'completed', input: { command: 'echo preview' }, result: 'full output',
        createdAt: 1_000, startedAt: 1_000, completedAt: 1_100, execStartedAt: null, execCompletedAt: null, description: null,
    }, children: [],
}

describe('ToolCard inline focus', () => {
    it('keeps focus on the toggle while expanding and collapsing in place', () => {
        const { container } = renderWithExpansion(
            <I18nProvider><ToolCard api={{} as ApiClient} sessionId="session-1" metadata={null} terminalToolDisplayMode="compact" disabled={false} onDone={() => {}} block={block} /></I18nProvider>
        )
        const toggle = container.querySelector('button')!
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('full output')).toBeNull()
        toggle.focus()
        fireEvent.click(toggle)
        expect(toggle).toHaveFocus()
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('full output')).toBeVisible()
        expect(screen.queryByRole('dialog')).toBeNull()
        fireEvent.click(toggle)
        expect(toggle).toHaveFocus()
        expect(screen.queryByText('full output')).toBeNull()
    })
})

function renderWithExpansion(ui: ReactElement) {
    return render(ui, { wrapper: ChatCardExpansionProvider })
}

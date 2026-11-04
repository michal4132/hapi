import type { ReactElement } from 'react'
import { ChatCardExpansionProvider } from '@/components/AssistantChat/cardExpansion'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ApiClient } from '@/api/client'
import type { ToolCallBlock } from '@/chat/types'
import { ToolCard } from '@/components/ToolCard/ToolCard'
import { I18nProvider } from '@/lib/i18n-context'

function renderDetailedBash(command: string, state: 'pending' | 'completed' = 'completed') {
    const completed = state === 'completed'
    const block: ToolCallBlock = {
        kind: 'tool-call',
        id: 'tool-1',
        localId: null,
        createdAt: 1_000,
        tool: {
            id: 'tool-1',
            name: 'Bash',
            state,
            input: { command },
            createdAt: 1_000,
            startedAt: completed ? 1_000 : null,
            completedAt: completed ? 1_500 : null,
            execStartedAt: null,
            execCompletedAt: null,
            description: null,
            result: completed ? 'ok' : undefined,
        },
        children: [],
    }

    const view = renderWithExpansion(
        <I18nProvider>
            <ToolCard
                api={{} as ApiClient}
                sessionId="session-1"
                metadata={null}
                terminalToolDisplayMode="detailed"
                disabled={false}
                onDone={() => {}}
                block={block}
            />
        </I18nProvider>
    )

    return view.container.querySelector('button')!
}

describe('ToolCard inline presentation', () => {
    it('shows the command once and output without redundant section headings', () => {
        const header = renderDetailedBash('echo hello && pwd')
        expect(header).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('echo hello && pwd', { selector: 'pre' })).toBeVisible()
        expect(screen.getByText('Input')).not.toBeVisible()
        expect(screen.queryByText('Result')).not.toBeInTheDocument()
        expect(screen.getByText('Started')).not.toBeVisible()
        expect(screen.getAllByText('ok').length).toBeGreaterThan(0)
    })

    it('keeps pending commands discoverable before output exists', () => {
        const header = renderDetailedBash('pwd', 'pending')
        expect(header).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByText('pwd', { selector: 'pre' })).toBeVisible()
    })
})

function renderWithExpansion(ui: ReactElement) {
    return render(ui, { wrapper: ChatCardExpansionProvider })
}

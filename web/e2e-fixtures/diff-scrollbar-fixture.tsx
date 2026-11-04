import React from 'react'
import ReactDOM from 'react-dom/client'
import '../src/index.css'
import { ToolCard } from '../src/components/ToolCard/ToolCard'
import { ChatCardExpansionProvider } from '../src/components/AssistantChat/cardExpansion'
import { I18nProvider } from '../src/lib/i18n-context'
import type { ApiClient } from '../src/api/client'
import type { ToolCallBlock } from '../src/chat/types'

const longDiff = `@@ -1 +1,95 @@\n-before\n${Array.from({ length: 95 }, (_, index) =>
    '+' + (index === 94 ? 'long diff content '.repeat(40) : `line ${index + 1}`),
).join('\n')}`

const codexPatchBlock: ToolCallBlock = {
    kind: 'tool-call', localId: null, createdAt: 1_000, children: [],
    id: 'fixture-codex-patch',
    tool: {
        state: 'completed', createdAt: 1_000, startedAt: 1_000, completedAt: 1_100,
        execStartedAt: null, execCompletedAt: null, description: null,
        id: 'fixture-codex-patch',
        name: 'CodexPatch',
        input: {
            changes: {
                '/repo/example.ts': {
                    type: 'update',
                    unified_diff: longDiff,
                },
                '/repo/next.ts': { type: 'update', unified_diff: '@@ -1 +1 @@\n-before\n+after' },
                '/repo/last.ts': { type: 'update', unified_diff: longDiff },
            },
        },
    },
}

const terminalBlock: ToolCallBlock = {
    ...codexPatchBlock,
    id: 'fixture-terminal-scrollbar',
    tool: {
        ...codexPatchBlock.tool,
        id: 'fixture-terminal-scrollbar',
        name: 'CodexBash',
        input: { command: Array.from({ length: 6 }, () => `echo ${'command argument '.repeat(30)}`).join('\n') },
        result: { stdout: Array.from({ length: 95 }, (_, i) => `line ${i} ${'output value '.repeat(30)}`).join('\n') },
    },
}

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <I18nProvider>
            <ChatCardExpansionProvider>
                <div className="flex h-screen min-h-0 flex-col">
                    <header className="h-20 shrink-0">Diff scrollbar fixture</header>
                    <div className="app-scroll-y chat-scroll-y min-h-0 flex-1 overflow-x-hidden">
                        <div className="chat-scroll-content mx-auto w-full max-w-content min-w-0 p-3">
                            <div className="happy-thread-messages flex flex-col gap-3">
                                <div className="h-96 shrink-0">Earlier messages</div>
                                <div className="happy-message px-1 min-w-0 max-w-full overflow-x-hidden">
                                    <div className="py-1 min-w-0 max-w-full overflow-x-hidden" data-testid="toolcard-codex-patch">
                                        <ToolCard api={{} as ApiClient} sessionId="fixture-session" metadata={null} terminalToolDisplayMode="compact" disabled={false} onDone={() => {}} block={codexPatchBlock} />
                                    </div>
                                    <div className="py-1 min-w-0 max-w-full overflow-x-hidden" data-testid="toolcard-terminal">
                                        <ToolCard api={{} as ApiClient} sessionId="fixture-session" metadata={null} terminalToolDisplayMode="compact" disabled={false} onDone={() => {}} block={terminalBlock} />
                                    </div>
                                </div>
                                <div className="h-96 shrink-0">Following messages</div>
                            </div>
                        </div>
                    </div>
                    <footer className="h-24 shrink-0">Composer</footer>
                </div>
            </ChatCardExpansionProvider>
        </I18nProvider>
    </React.StrictMode>
)

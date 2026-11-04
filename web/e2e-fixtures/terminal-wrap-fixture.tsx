import React from 'react'
import ReactDOM from 'react-dom/client'
import '../src/index.css'
import { CliOutputBlock } from '../src/components/CliOutputBlock'
import { DiffView } from '../src/components/DiffView'
import { MarkdownRenderer } from '../src/components/MarkdownRenderer'
import { ToolCard } from '../src/components/ToolCard/ToolCard'
import { TerminalContent } from '../src/components/ToolCard/TerminalContent'
import { ChatCardExpansionProvider } from '../src/components/AssistantChat/cardExpansion'
import { I18nProvider } from '../src/lib/i18n-context'
import type { ApiClient } from '../src/api/client'
import type { ToolCallBlock } from '../src/chat/types'

const terminalPayload = `<command-name>node scripts/render-report --source ./fixtures/mobile-terminal-wrap-fidelity-with-a-deliberately-long-path-and-unbroken-identifier.json --destination ./artifacts/mobile-preview.md</command-name><command-args>--format markdown
--include "한글 mixed-language summary"
--filter "status:active AND owner:platform"
--verbose</command-args><local-command-stdout>| 항목 | 상태 | 설명 |
| --- | --- | --- |
| mobile-wrap | 성공 | 한글과 English text are both preserved |

long stdout text wraps naturally at the mobile code surface without changing source whitespace
${Array.from({ length: 100 }, (_, index) => `row-${String(index + 1).padStart(3, '0')} | value`).join('\n')}</local-command-stdout>`

const codexDiffBlock: ToolCallBlock = {
    kind: 'tool-call', id: 'fixture-codex-diff', localId: null, createdAt: 1_000,
    tool: {
        id: 'fixture-codex-diff', name: 'CodexDiff', state: 'completed',
        input: { unified_diff: 'diff --git a/example.ts b/example.ts\n--- a/example.ts\n+++ b/example.ts\n@@ -1 +1 @@\n-before\n+after with a deliberately long value that must wrap in the CodexDiff ToolCard' },
        createdAt: 1_000, startedAt: 1_000, completedAt: 1_100, execStartedAt: null, execCompletedAt: null, description: null,
    }, children: [],
}

const terminalPreviewBlock: ToolCallBlock = {
    ...codexDiffBlock,
    id: 'fixture-terminal-preview',
    tool: {
        ...codexDiffBlock.tool,
        id: 'fixture-terminal-preview',
        name: 'CodexBash',
        input: { command: Array.from({ length: 6 }, (_, i) => `echo line-${i} ${'command argument '.repeat(20)}`).join('\n') },
        result: { stdout: Array.from({ length: 20 }, (_, i) => `line-${i} ${'output value '.repeat(20)}`).join('\n') },
    },
}

const heredocCommand = String.raw`/opt/homebrew/bin/bash -lc "python3 - <<'PY'
from pathlib import Path
s=Path('/tmp/cwbeat-flash-write-completion.py').read_text().split('\\nimport itertools')[0]
s+='''
import itertools
results=[]
for selector,bit9,opcode,address,duration in itertools.product([0,1],[0,0x200],[0x20,0xd8],[0,0x123456,0xffffff,0x1000000,0xffffffff],[99,100]):
 r=Run('top',{0x40030024:1|bit9,0x40030014:0})
 result=r.run(0x47754,[selector,0,opcode,address],stack=[duration])
 assert result==(0x462 if duration<100 else 0)
 commands=[v for a,v in r.values() if a==0x4003000c]
 encoded=((address<<8)|opcode)&0xffffffff
 expected=[6,5,encoded]+([5] if duration>=100 else []) if bit9 else [6,encoded]
 assert commands==expected,(selector,bit9,opcode,address,duration,commands,expected)
 assert any(a==0x40030010 and v==0x1000003 for a,v in r.values())
 assert not r.word(0x40030000)&1
 assert r.u.mem_read(0x2000062c,1)==b'\\\\x01'
 results.append(dict(selector=selector,bit9=bool(bit9),opcode=opcode,address=address,duration=duration,result=result,writes=r.writes,reads=r.read_counts))
Path('/tmp/cwbeat-flash-erase-chain.json').write_text(json.dumps({'count':len(results),'cases':results},indent=2)+'\\\\n')
print('PASS',len(results),'native erase setup/completion cases; delay only stubbed')
'''
Path('/tmp/cwbeat-flash-erase-chain.py').write_text(s)
PY
/tmp/cwbeat-native-fw-venv/bin/python /tmp/cwbeat-flash-erase-chain.py > /tmp/cwbeat-flash-erase-chain.log 2>&1
cat /tmp/cwbeat-flash-erase-chain.log"`

const heredocBlock: ToolCallBlock = {
    ...terminalPreviewBlock,
    tool: {
        ...terminalPreviewBlock.tool,
        input: { command: heredocCommand },
        result: { stdout: `artifact/${'unbroken'.repeat(50)}` },
    },
}

const markdownCode = Array.from({ length: 123 }, (_, index) => {
    const line = index + 1
    if (line === 10) return 'const tenth = "two-digit gutter"'
    if (line === 100) return 'const oneHundredth = "three-digit gutter"'
    return `const line${line} = "sample"`
}).join('\n')

function fencedCode(language: 'markdown' | 'md') {
    return [`\`\`\`${language}`, markdownCode, '\`\`\`'].join('\n')
}

function TerminalWrapFixture() {
    return (
        <div className="flex flex-col gap-4" data-testid="terminal-wrap-fixture">
            <CliOutputBlock text={terminalPayload} />
            <div data-testid="diff-preview">
                <DiffView
                    oldString="const status = 'before'\n"
                    newString="const status = 'after with a deliberately long value that must use the shared global wrap preference'\n"
                    filePath="src/mobile-terminal.ts"
                />
            </div>
            <div data-testid="diff-inline">
                <DiffView
                    oldString="const status = 'before'\n"
                    newString="const status = 'after with a deliberately long value that must wrap in the standalone inline surface'\n"
                    filePath="src/standalone-inline.ts"
                    variant="inline"
                    size="comfortable"
                />
            </div>
            <div data-testid="toolcard-codex-diff">
                <ToolCard api={{} as ApiClient} sessionId="fixture-session" metadata={null} terminalToolDisplayMode="detailed" disabled={false} onDone={() => {}} block={codexDiffBlock} />
            </div>
            <div data-testid="markdown-gutter-fixtures" className="flex flex-col gap-4">
                <div data-testid="markdown-gutter-markdown">
                    <MarkdownRenderer content={fencedCode('markdown')} />
                </div>
                <div data-testid="markdown-gutter-md">
                    <MarkdownRenderer content={fencedCode('md')} />
                </div>
                <div data-testid="markdown-gutter-standalone">
                    <MarkdownRenderer standalone content={fencedCode('markdown')} />
                </div>
            </div>
            <div data-testid="terminal-tool-preview">
                <TerminalContent block={terminalPreviewBlock} />
            </div>
            <div data-testid="terminal-heredoc">
                <TerminalContent block={heredocBlock} />
            </div>
        </div>
    )
}

const rootEl = document.getElementById('root')
if (rootEl) {
    ReactDOM.createRoot(rootEl).render(
        <React.StrictMode>
            <I18nProvider>
                <ChatCardExpansionProvider>
                    <TerminalWrapFixture />
                </ChatCardExpansionProvider>
            </I18nProvider>
        </React.StrictMode>
    )
}

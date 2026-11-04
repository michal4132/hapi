import { useLayoutEffect, useMemo, useRef, useState, useId } from 'react'
import { safeStringify } from '@hapi/protocol'
import type { ToolCallBlock } from '@/chat/types'
import { CopyIcon, CheckIcon, WrapIcon } from '@/components/icons'
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard'
import { useCodeWrap } from '@/hooks/useCodeWrap'
import { useTranslation } from '@/lib/use-translation'
import { terminalOutput } from './toolResultData'
import { commandPreview } from './commandPreview'

function CopyText({ text }: { text: string }) {
    const { t } = useTranslation()
    const { copied, copy } = useCopyToClipboard()
    return <button type="button" title={t(copied ? 'message.copied' : 'code.copy')}
        aria-label={t(copied ? 'message.copied' : 'code.copy')}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--app-hint)] hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
        onClick={() => copy(text)}>
        {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
    </button>
}

const COMMAND_PREVIEW_LINES = 4
const OUTPUT_PREVIEW_LINES = 12

function tailPreview(text: string, lines: number): { text: string; truncated: boolean } {
    // A final newline terminates the last line; it isn't another empty line.
    let start = text.endsWith('\n') ? text.length - 1 : text.length
    for (let line = 0; line < lines; line += 1) {
        if (start <= 0) return { text, truncated: false }
        start = text.lastIndexOf('\n', start - 1)
        if (start < 0) return { text, truncated: false }
    }
    return { text: text.slice(start + 1), truncated: true }
}

function TerminalSection({ text, output }: { text: string; output?: string }) {
    const { t } = useTranslation()
    const id = useId()
    // Command and output describe one action, so they can be read together.
    const [expanded, setExpanded] = useState(false)
    const { codeWrap: wrap, setCodeWrap: setWrap } = useCodeWrap('terminal')
    const [wrapsPastPreview, setWrapsPastPreview] = useState(false)
    const previewLines = output ? OUTPUT_PREVIEW_LINES : COMMAND_PREVIEW_LINES
    const preview = useMemo(() => tailPreview(text, previewLines), [text, previewLines])
    const displayText = output && !expanded ? preview.text : text
    const longContent = preview.truncated || wrapsPastPreview
    const codeRef = useRef<HTMLPreElement>(null)
    useLayoutEffect(() => {
        if (!codeRef.current) return
        const code = codeRef.current
        const measure = () => {
            if (code.scrollHeight === 0) return
            const lineHeight = Number.parseFloat(getComputedStyle(code).lineHeight)
            setWrapsPastPreview(code.scrollHeight > Math.ceil(previewLines * lineHeight))
        }
        measure()
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
        observer?.observe(code)
        return () => observer?.disconnect()
    }, [displayText, wrap, previewLines])

    const collapsed = longContent && !expanded
    return <div className={output
        ? 'border-t border-[var(--app-border)] bg-[color-mix(in_srgb,var(--app-subtle-bg)_45%,transparent)] px-3 py-2'
        : 'px-3 pb-2'} data-tool-output={output} data-tool-section>
        <div className="grid min-w-0 grid-cols-[0.75rem_minmax(0,1fr)_auto] items-start gap-x-2.5">
            <span aria-hidden="true" className="flex h-5 items-center justify-center font-mono text-xs leading-5 text-[var(--app-hint)]">
                {output ? <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                    <path d="M4 3v7h8m-3-3 3 3-3 3"
                        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg> : '$'}
            </span>
            {/* Reserve scrollbar space during layout. */}
            <div id={id} className="code-scrollbar min-w-0 overflow-x-scroll overflow-y-hidden text-xs leading-5">
                {/* Keep the horizontal scrollbar outside the line-limited preview. */}
                <div className="flex min-w-0 flex-col overflow-y-clip"
                    style={{ maxHeight: collapsed ? `${previewLines}lh` : undefined, justifyContent: output && collapsed ? 'flex-end' : undefined }}>
                    <pre ref={codeRef} data-terminal-text
                        className="m-0 min-w-0 shrink-0 font-mono"
                        style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre', overflowWrap: wrap ? 'anywhere' : 'normal', wordBreak: 'normal' }}>
                        {displayText}
                    </pre>
                </div>
            </div>
            <div className="flex shrink-0 items-start">
                <button type="button" data-tool-resize aria-pressed={wrap}
                    title={t(wrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    aria-label={t(wrap ? 'code.wrap.disable' : 'code.wrap.enable')}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--app-hint)] hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
                    onClick={() => setWrap(!wrap)}>
                    <WrapIcon className="h-3.5 w-3.5" />
                </button>
                <CopyText text={text} />
            </div>
            {longContent ? <button type="button" data-tool-section-toggle aria-expanded={expanded} aria-controls={id}
                aria-label={output ? `${t(expanded ? 'tool.output.collapse' : 'tool.output.expand')} (${output})` : undefined}
                className="col-start-2 col-end-4 mt-1 justify-self-start rounded py-1 text-xs text-[var(--app-link)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
                onClick={() => setExpanded(value => !value)}>
                {t(output ? expanded ? 'tool.output.collapse' : 'tool.output.expand' : expanded ? 'tool.command.collapse' : 'tool.command.expand')}
            </button> : null}
        </div>
    </div>
}

export function TerminalContent({ block }: { block: ToolCallBlock }) {
    const command = commandPreview(block.tool.input) ?? safeStringify(block.tool.input)
    const { streams } = terminalOutput(block.tool.result)
    return <div className="min-w-0" data-terminal-tool-detail>
        <TerminalSection text={command} />
        {streams.map(stream => <TerminalSection key={stream.name} text={stream.text} output={stream.name} />)}
    </div>
}

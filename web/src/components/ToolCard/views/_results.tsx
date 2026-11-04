import { extractCodexBashDisplay, extractTextFromResult, parseCodexBashOutput, terminalOutput } from '../toolResultData'
import { ChatCardDetails } from '@/components/AssistantChat/cardExpansion'
import type { ToolViewComponent, ToolViewProps } from '@/components/ToolCard/views/_all'
import type { ToolCallBlock } from '@/chat/types'
import type { ReactNode } from 'react'
import { isObject, safeStringify } from '@hapi/protocol'
import { CodeBlock } from '@/components/CodeBlock'
import { MarkdownRenderer } from '@/components/MarkdownRenderer'
import { ChecklistList, extractTodoChecklist } from '@/components/ToolCard/checklist'
import { basename, resolveDisplayPath } from '@/utils/path'
import { getInputStringAny } from '@/lib/toolInputUtils'
import { isGoalToolName, parseGoalToolResult } from '@/components/ToolCard/goalTools'
import { isAskUserQuestionToolName } from '@/components/ToolCard/askUserQuestion'
import { isRequestUserInputToolName } from '@/components/ToolCard/requestUserInput'
import { resolveToolNameAlias } from '@/components/ToolCard/toolNameAliases'
import { isTerminalToolBlock } from '@/chat/toolGroups'
import { GoalView } from '@/components/ToolCard/views/GoalView'
import {
    getCodexAgentActivity,
    getCodexAgentTargets,
    parseCodexCloseAgentResult,
    parseCodexListAgentsResult,
    parseCodexSpawnAgentResult,
    parseCodexWaitAgentResult
} from '@/components/ToolCard/codexAgents'

export function getMutationResultRenderMode(text: string, state: string): { mode: 'code' | 'auto'; language?: string } {
    const isMultiline = text.split('\n').length > 3
    const mode = state === 'error' || isMultiline ? 'code' as const : 'auto' as const
    return { mode, language: mode === 'code' ? 'text' : undefined }
}

function looksLikeHtml(text: string): boolean {
    const trimmed = text.trimStart()
    return trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('<div') || trimmed.startsWith('<span')
}

function looksLikeJson(text: string): boolean {
    const trimmed = text.trim()
    return (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))
}

function parseStandaloneMarkdownCodeBlock(text: string): { language: string; code: string } | null {
    const trimmed = text.trim()
    const fence = trimmed.startsWith('```') ? '```' : trimmed.startsWith('~~~') ? '~~~' : null
    if (!fence) return null

    const lines = trimmed.split('\n')
    if (lines.length < 2) return null

    const lastLine = lines[lines.length - 1]?.trim()
    if (lastLine !== fence) return null

    const firstLine = lines[0] ?? ''
    const language = firstLine.slice(fence.length).trim().split(/\s+/, 1)[0] || 'text'
    return {
        language,
        code: lines.slice(1, -1).join('\n')
    }
}

const codeLanguageByExtension: Record<string, string> = {
    c: 'c',
    cc: 'c',
    conf: 'ini',
    cpp: 'c',
    cs: 'csharp',
    css: 'css',
    cjs: 'javascript',
    cts: 'typescript',
    diff: 'diff',
    dockerfile: 'dockerfile',
    go: 'go',
    graphql: 'graphql',
    h: 'c',
    htm: 'html',
    html: 'html',
    ini: 'ini',
    java: 'java',
    js: 'javascript',
    json: 'json',
    jsx: 'jsx',
    kt: 'kotlin',
    kts: 'kotlin',
    m: 'c',
    makefile: 'make',
    md: 'markdown',
    mjs: 'javascript',
    mts: 'typescript',
    patch: 'diff',
    php: 'php',
    ps1: 'powershell',
    py: 'python',
    rb: 'ruby',
    rs: 'rust',
    scss: 'scss',
    sh: 'shellscript',
    sql: 'sql',
    swift: 'swift',
    toml: 'toml',
    ts: 'typescript',
    tsx: 'tsx',
    xml: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    zsh: 'shellscript'
}

function inferCodeLanguageFromPath(path: string | null): string | null {
    if (!path) return null
    const name = basename(path).toLowerCase()
    if (name === 'dockerfile') return 'dockerfile'
    if (name === 'makefile') return 'make'

    const ext = name.includes('.') ? name.split('.').pop() : null
    if (!ext) return null
    return codeLanguageByExtension[ext] ?? null
}

function looksLikeCodeContent(text: string): string | null {
    if (looksLikeJson(text)) return 'json'
    if (looksLikeHtml(text)) return 'html'
    if (text.trimStart().startsWith('diff --git') || text.trimStart().startsWith('@@ ')) return 'diff'
    if (text.startsWith('#!/bin/bash') || text.startsWith('#!/usr/bin/env bash') || text.startsWith('#!/bin/sh')) return 'shellscript'
    if (/^\s*(import|export)\s.+from\s+['"][^'"]+['"]/m.test(text)) return 'typescript'
    if (/^\s*(const|let|var|function|class|interface|type)\s+\w+/m.test(text)) return 'typescript'
    if (/^\s*def\s+\w+\(|^\s*class\s+\w+\(|^\s*from\s+\w+\s+import\s+/m.test(text)) return 'python'
    return null
}

function inferCodeLanguage(path: string | null, text: string): string | null {
    return inferCodeLanguageFromPath(path) ?? looksLikeCodeContent(text)
}

function resultCodeBlockProps(presentation: ToolViewProps['presentation']) {
    // Expanded card bodies use the full-detail styling; trace rows stay compact.
    return presentation === 'expanded'
        ? { size: 'comfortable' as const, scrollY: true }
        : { showWrapToggle: false }
}

function terminalResultCodeBlockProps(presentation: ToolViewProps['presentation']) {
    return presentation === 'expanded'
        ? { size: 'comfortable' as const, defaultWrap: true, showLineNumbers: false, scrollY: false }
        : { ...resultCodeBlockProps(presentation), defaultWrap: true, showLineNumbers: false }
}

function renderResultBody(
    content: ReactNode,
    presentation: ToolViewProps['presentation']
) {
    if (presentation !== 'expanded') return content

    return (
        <div className="tool-result-quote rounded-lg bg-[var(--app-md-quote-bg)] px-3 py-2 text-sm leading-6 text-[var(--app-md-quote-fg)]">
            {content}
        </div>
    )
}

function renderMarkdown(text: string, presentation: ToolViewProps['presentation']) {
    return (
        <MarkdownRenderer
            content={text}
            className={presentation === 'expanded' ? 'text-[var(--app-md-quote-fg)]' : undefined}
        />
    )
}

function renderText(text: string, opts: { mode: 'markdown' | 'code' | 'auto'; language?: string; presentation: ToolViewProps['presentation'] }) {
    if (opts.mode === 'code') {
        return <CodeBlock code={text} language={opts.language ?? 'text'} {...resultCodeBlockProps(opts.presentation)} />
    }

    const standaloneCodeBlock = parseStandaloneMarkdownCodeBlock(text)

    if (opts.mode === 'markdown') {
        const markdown = renderMarkdown(text, opts.presentation)
        return standaloneCodeBlock
            ? <CodeBlock code={standaloneCodeBlock.code} language={standaloneCodeBlock.language} {...resultCodeBlockProps(opts.presentation)} />
            : renderResultBody(markdown, opts.presentation)
    }

    if (looksLikeHtml(text) || looksLikeJson(text)) {
        return <CodeBlock code={text} language={looksLikeJson(text) ? 'json' : 'html'} {...resultCodeBlockProps(opts.presentation)} />
    }

    if (standaloneCodeBlock) {
        return <CodeBlock code={standaloneCodeBlock.code} language={standaloneCodeBlock.language} {...resultCodeBlockProps(opts.presentation)} />
    }

    return renderResultBody(renderMarkdown(text, opts.presentation), opts.presentation)
}

function placeholderForState(block: ToolViewProps['block']): string {
    const state = block.tool.state
    // A pending question has no result to show and its state is 'running'
    // until the reply lands; label it as waiting instead of running.
    if (state === 'running' && block.tool.permission?.status === 'pending'
        && (isAskUserQuestionToolName(block.tool.name) || isRequestUserInputToolName(block.tool.name))) {
        return 'Waiting for your reply'
    }
    if (state === 'pending') return 'Waiting for permission…'
    if (state === 'running') return 'Running…'
    return '(no output)'
}

function RawJsonDevOnly(props: { value: unknown; presentation: ToolViewProps['presentation'] }) {
    if (!import.meta.env.DEV) return null
    if (props.value === null || props.value === undefined) return null

    return (
        <ChatCardDetails title="Raw JSON" className="mt-3" summaryClassName="cursor-pointer text-xs font-medium text-[var(--app-hint)]">
            <div className="mt-2">
                <CodeBlock code={safeStringify(props.value)} language="json" title="Raw JSON" {...resultCodeBlockProps(props.presentation)} />
            </div>
        </ChatCardDetails>
    )
}

function extractReadFileContent(result: unknown): { filePath: string | null; content: string } | null {
    if (!isObject(result)) return null
    const file = isObject(result.file) ? result.file : null
    if (!file) return null

    const content = typeof file.content === 'string' ? file.content : null
    if (content === null) return null

    const filePath = typeof file.filePath === 'string'
        ? file.filePath
        : typeof file.file_path === 'string'
            ? file.file_path
            : null

    return { filePath, content }
}

function isReadFileToolCall(toolName: string, input: unknown): boolean {
    if (toolName === 'Read' || toolName === 'NotebookRead' || toolName === 'read') return true

    const normalizedName = toolName.toLowerCase()
    if (normalizedName.includes('read_file') || normalizedName.includes('readfile')) return true

    if (!isObject(input)) return false
    if (Array.isArray(input.parsed_cmd)) {
        return input.parsed_cmd.some((cmd) => isObject(cmd) && cmd.type === 'read')
    }

    return false
}

function extractReadPathFromInput(input: unknown): string | null {
    if (!isObject(input)) return null

    const directPath = getInputStringAny(input, ['file_path', 'filePath', 'path', 'name'])
    if (directPath) return directPath

    if (Array.isArray(input.parsed_cmd)) {
        for (const cmd of input.parsed_cmd) {
            if (!isObject(cmd) || cmd.type !== 'read') continue
            const parsedPath = getInputStringAny(cmd, ['name', 'path', 'file_path'])
            if (parsedPath) return parsedPath
        }
    }

    return null
}

/**
 * Some agents (agy) prefix every read line with its true file line number
 * ("50: <line>", "51: <line>", …). Detect that format when the prefixes are
 * strictly consecutive, strip them, and return the starting line so the code
 * block's gutter can be offset to the real numbers instead of restarting at 1
 * (which misleads a partial read into looking like it started at line 1).
 * Returns null when the text isn't a consecutively-numbered block.
 */
export function parseNumberedFileLines(text: string): { startLine: number; body: string } | null {
    const lines = text.split('\n')
    if (lines.length < 2) return null
    let startLine: number | null = null
    let expected = 0
    const body: string[] = []
    for (const line of lines) {
        const match = line.match(/^(\d+): ?(.*)$/)
        if (!match) return null
        const n = Number(match[1])
        if (startLine === null) { startLine = n; expected = n }
        if (n !== expected) return null
        expected++
        body.push(match[2])
    }
    return startLine === null ? null : { startLine, body: body.join('\n') }
}

export function unwrapOpencodeReadOutput(text: string): { path: string | null; body: string; isOpencodeRead: boolean } {
    const wrapper = text.match(/^<path>([\s\S]*?)<\/path>\s*<type>file<\/type>\s*<content>\n?([\s\S]*)<\/content>\s*$/)
    if (!wrapper) return { path: null, body: text, isOpencodeRead: false }
    return {
        path: wrapper[1].trim(),
        body: wrapper[2].replace(/\n\(End of file[^)]*\)\n?$/, ''),
        isOpencodeRead: true
    }
}

function renderReadTextResult(text: string, path: string | null, presentation: ToolViewProps['presentation'], parseNumberedLines: boolean) {
    // A file read is line-oriented content: render it in a code block (monospace
    // + line-number gutter) even when the extension is unknown (.txt, .log, agy
    // step output …), so it reads as clean numbered lines instead of a
    // soft-wrapped prose quote.
    const numbered = parseNumberedLines ? parseNumberedFileLines(text) : null
    const body = numbered ? numbered.body : text
    const language = inferCodeLanguage(path, body) ?? 'text'
    return (
        <CodeBlock
            code={body}
            language={language}
            title="File content"
            startLineNumber={numbered?.startLine}
            {...resultCodeBlockProps(presentation)}
        />
    )
}

function ResultMetaPill(props: { children: ReactNode }) {
    return (
        <span className="inline-flex w-fit items-center rounded-full border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-2 py-0.5 font-mono text-[11px] leading-5 text-[var(--app-hint)]">
            {props.children}
        </span>
    )
}

function ResultStatusPill(props: { text: string }) {
    return <ResultMetaPill>{props.text}</ResultMetaPill>
}

function extractLineList(text: string): string[] {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
}

function isProbablyMarkdownList(text: string): boolean {
    const trimmed = text.trimStart()
    return trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.startsWith('1. ')
}

const AskUserQuestionResultView: ToolViewComponent = (props: ToolViewProps) => {
    const answers = props.block.tool.permission?.answers ?? null

    // If answers exist, AskUserQuestionView already shows them with highlighting
    // Return null to avoid duplicate display
    if (answers && Object.keys(answers).length > 0) {
        return null
    }

    // Fallback for tools without structured answers
    return <MarkdownResultView {...props} />
}

// Top-level commands use TerminalContent; child trace rows keep compact code blocks.
const TerminalResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result
    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    // Legacy Codex file reads retain their language and numbered-file formatting.
    if (props.block.tool.name === 'CodexBash'
        && isReadFileToolCall(props.block.tool.name, props.block.tool.input)
        && !extractCodexBashDisplay(result)) {
        return <GenericResultView {...props} />
    }

    const { streams, exitCode } = terminalOutput(result)
    const done = exitCode === 0 || (isObject(result) && result.status === 'completed')
    return (
        <>
            <div className="flex flex-col gap-2">
                {exitCode !== null && exitCode !== 0 ? <ResultMetaPill>exit {exitCode}</ResultMetaPill> : null}
                {streams.map(stream => (
                    <CodeBlock key={stream.name} code={stream.text} language="text" title={stream.name}
                        {...terminalResultCodeBlockProps(props.presentation)} />
                ))}
                {streams.length === 0 ? <ResultStatusPill text={done ? 'Done' : '(no output)'} /> : null}
            </div>
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const MarkdownResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result

    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const text = extractTextFromResult(result)
    if (text) {
        return (
            <>
                {renderText(text, { mode: 'auto', presentation: props.presentation })}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            <ResultStatusPill text="(no output)" />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const LineListResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result

    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const text = extractTextFromResult(result)
    if (!text) {
        return (
            <>
                <ResultStatusPill text="(no output)" />
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    if (isProbablyMarkdownList(text)) {
        return (
            <>
                {renderResultBody(renderMarkdown(text, props.presentation), props.presentation)}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    const lines = extractLineList(text)
    if (lines.length === 0) {
        return (
            <>
                <ResultStatusPill text="(no output)" />
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            {renderResultBody(
                <div className="flex flex-col gap-1">
                    {lines.map((line) => (
                        <div key={line} className={props.presentation === 'expanded' ? 'text-sm font-mono text-[var(--app-md-quote-fg)] break-all' : 'text-sm font-mono text-[var(--app-fg)] break-all'}>
                            {line}
                        </div>
                    ))}
                </div>,
                props.presentation
            )}
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const ReadResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result

    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const file = extractReadFileContent(result)
    if (file) {
        const path = file.filePath ? resolveDisplayPath(file.filePath, props.metadata) : null
        return (
            <>
                {path ? (
                    <div className="mb-2 text-xs text-[var(--app-hint)] font-mono break-all">
                        {basename(path)}
                    </div>
                ) : null}
                {renderReadTextResult(file.content, path, props.presentation, props.block.tool.nativeKind === 'agy-numbered-read')}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    const text = extractTextFromResult(result)
    if (text) {
        const unwrapped = unwrapOpencodeReadOutput(text)
        const path = unwrapped.path ?? extractReadPathFromInput(props.block.tool.input)
        const displayPath = path ? resolveDisplayPath(path, props.metadata) : null
        return (
            <>
                {renderReadTextResult(unwrapped.body, displayPath, props.presentation, unwrapped.isOpencodeRead || props.block.tool.nativeKind === 'agy-numbered-read')}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            <ResultStatusPill text="(no output)" />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const MutationResultView: ToolViewComponent = (props: ToolViewProps) => {
    const { state, result } = props.block.tool

    if (result === undefined || result === null) {
        if (state === 'completed') {
            return <ResultStatusPill text="Done" />
        }
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const text = extractTextFromResult(result)
    if (typeof text === 'string' && text.trim().length > 0) {
        const className = state === 'error' ? 'text-red-600' : 'text-[var(--app-fg)]'
        const { mode, language } = getMutationResultRenderMode(text, state)
        return (
            <>
                <div className={`text-sm ${className}`}>
                    {renderText(text, { mode, language, presentation: props.presentation })}
                </div>
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            <ResultStatusPill text={state === 'completed' ? 'Done' : '(no output)'} />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const CodexPatchResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result
    const text = extractTextFromResult(result)
    if (text) {
        return (
            <>
                {renderText(text, { mode: 'auto', presentation: props.presentation })}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    // The file diffs are the output; successful patches need no empty-output badge.
    if (props.block.tool.state === 'completed' && !(isObject(result) && result.success === false)) {
        return <RawJsonDevOnly value={result} presentation={props.presentation} />
    }

    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    return (
        <>
            <ResultStatusPill text="(no output)" />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const CodexReasoningResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result
    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const text = extractTextFromResult(result)
    if (text) {
        return (
            <>
                {renderText(text, { mode: 'auto', presentation: props.presentation })}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            <ResultStatusPill text="(no output)" />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const CodexDiffResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result
    if (result === undefined || result === null) {
        return props.block.tool.state === 'completed'
            ? <ResultStatusPill text="Done" />
            : <ResultStatusPill text={placeholderForState(props.block)} />
    }

    const text = extractTextFromResult(result)
    if (text) {
        return (
            <>
                {renderText(text, { mode: 'code', language: 'diff', presentation: props.presentation })}
                <RawJsonDevOnly value={result} presentation={props.presentation} />
            </>
        )
    }

    return (
        <>
            <ResultStatusPill text="Done" />
            <RawJsonDevOnly value={result} presentation={props.presentation} />
        </>
    )
}

const TodoWriteResultView: ToolViewComponent = (props: ToolViewProps) => {
    const todos = extractTodoChecklist(props.block.tool.input, props.block.tool.result)
    if (todos.length === 0) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    return <ChecklistList items={todos} />
}

function AgentIdPill(props: { label: string; value: string }) {
    return (
        <ResultMetaPill>
            <span className="font-sans">{props.label}: </span>
            <span>{props.value}</span>
        </ResultMetaPill>
    )
}

const CodexAgentResultView: ToolViewComponent = (props: ToolViewProps) => {
    const { name, state, result, input } = props.block.tool
    const showDetails = props.presentation === 'expanded'

    if (result === undefined || result === null) {
        return <ResultStatusPill text={getCodexAgentActivity(input) ?? placeholderForState(props.block)} />
    }

    if (state === 'error') {
        const text = extractTextFromResult(result)
        return (
            <div className="text-sm text-red-600">
                {text?.trim() ? text : 'Agent tool failed'}
            </div>
        )
    }

    if (name === 'spawn_agent') {
        const parsed = parseCodexSpawnAgentResult(result)
        if (parsed) {
            return (
                <div className="flex flex-wrap gap-2">
                    <ResultStatusPill text="Agent launched" />
                    {parsed.nickname ? <AgentIdPill label="Name" value={parsed.nickname} /> : null}
                    {parsed.taskName ? <AgentIdPill label="Task" value={parsed.taskName} /> : null}
                    {parsed.agentId ? <AgentIdPill label="ID" value={parsed.agentId} /> : null}
                    {showDetails ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
                </div>
            )
        }
    }

    if (name === 'wait_agent') {
        const parsed = parseCodexWaitAgentResult(result)
        if (parsed) {
            if (parsed.statuses.length === 0) {
                return <ResultStatusPill text={parsed.timedOut ? 'Timed out' : parsed.message ?? 'No status'} />
            }

            return (
                <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-2">
                        {parsed.timedOut ? <ResultStatusPill text="Timed out" /> : null}
                        <ResultStatusPill text={`${parsed.statuses.length} agent${parsed.statuses.length === 1 ? '' : 's'}`} />
                        {Object.entries(parsed.statuses.reduce<Record<string, number>>((counts, status) => {
                            counts[status.state] = (counts[status.state] ?? 0) + 1
                            return counts
                        }, {})).map(([status, count]) => (
                            <ResultStatusPill key={status} text={`${count} ${status}`} />
                        ))}
                    </div>
                    {showDetails ? (
                        <div className="flex flex-col gap-2">
                            {parsed.statuses.map((status) => (
                                <div key={status.agentId} className="rounded-xl border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-3 py-2">
                                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[var(--app-hint)]">
                                        <ResultStatusPill text={status.state} />
                                        <span className="font-mono break-all">{status.agentId}</span>
                                    </div>
                                    {status.text ? (
                                        <div className="text-sm text-[var(--app-fg)]">
                                            {renderText(status.text, { mode: 'auto', presentation: props.presentation })}
                                        </div>
                                    ) : null}
                                </div>
                            ))}
                        </div>
                    ) : null}
                    {showDetails ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
                </div>
            )
        }
    }

    if (name === 'close_agent' || name === 'interrupt_agent') {
        const parsed = parseCodexCloseAgentResult(result)
        if (parsed) {
            const targets = getCodexAgentTargets(input)
            return (
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-2">
                        <ResultStatusPill text={name === 'interrupt_agent' ? 'Agent interrupted' : 'Agent closed'} />
                        {targets[0] ? <AgentIdPill label="ID" value={targets[0]} /> : null}
                        <ResultStatusPill text={parsed.state} />
                    </div>
                    {showDetails && parsed.text ? (
                        <div className="text-sm text-[var(--app-fg)]">
                            {renderText(parsed.text, { mode: 'auto', presentation: props.presentation })}
                        </div>
                    ) : null}
                    {showDetails ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
                </div>
            )
        }
    }

    if (name === 'list_agents') {
        const agents = parseCodexListAgentsResult(result)
        if (agents) {
            return (
                <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-2">
                        <ResultStatusPill text={`${agents.length} live agent${agents.length === 1 ? '' : 's'}`} />
                        {Object.entries(agents.reduce<Record<string, number>>((counts, agent) => {
                            counts[agent.state] = (counts[agent.state] ?? 0) + 1
                            return counts
                        }, {})).map(([status, count]) => (
                            <ResultStatusPill key={status} text={`${count} ${status}`} />
                        ))}
                    </div>
                    {showDetails ? (
                        <div className="flex flex-col gap-2">
                            {agents.map((agent) => (
                                <div key={agent.agentId} className="border-b border-[var(--app-border)] py-2 last:border-b-0">
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--app-hint)]">
                                        <ResultStatusPill text={agent.state} />
                                        <span className="font-mono break-all">{agent.agentId}</span>
                                    </div>
                                    {agent.text ? <div className="mt-1 text-sm text-[var(--app-fg)]">{agent.text}</div> : null}
                                </div>
                            ))}
                        </div>
                    ) : null}
                    {showDetails ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
                </div>
            )
        }
    }

    const text = extractTextFromResult(result)
    if (text) {
        if (!showDetails) {
            return <ResultStatusPill text={state === 'completed' ? 'Done' : placeholderForState(props.block)} />
        }

        return (
            <>
                {renderText(text, { mode: 'auto', presentation: props.presentation })}
                {typeof result === 'object' ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
            </>
        )
    }

    return <ResultStatusPill text={state === 'completed' ? 'Done' : placeholderForState(props.block)} />
}

const SkillResultView: ToolViewComponent = (props: ToolViewProps) => {
    const { state, result, input } = props.block.tool

    if (result === undefined || result === null) {
        if (state === 'completed') {
            return <ResultStatusPill text="Skill loaded" />
        }
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    // For errors, show the error text
    if (state === 'error') {
        const text = extractTextFromResult(result)
        return (
            <div className="text-sm text-red-600">
                {text?.trim() ? text : 'Failed to load skill'}
            </div>
        )
    }

    // For successful loads, show just the skill name
    const skillName = getInputStringAny(input, ['skill'])
    return <ResultStatusPill text={skillName ? `Skill "${skillName}" loaded` : 'Skill loaded'} />
}

const GenericResultView: ToolViewComponent = (props: ToolViewProps) => {
    const result = props.block.tool.result

    if (result === undefined || result === null) {
        return <ResultStatusPill text={placeholderForState(props.block)} />
    }

    // Detect codex bash output format and render accordingly
    if (typeof result === 'string') {
        const parsed = parseCodexBashOutput(result)
        if (parsed) {
            return (
                <>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                        {parsed.exitCode !== null ? (
                            <ResultMetaPill>exit {parsed.exitCode}</ResultMetaPill>
                        ) : null}
                        {parsed.wallTime ? (
                            <ResultMetaPill>{parsed.wallTime}</ResultMetaPill>
                        ) : null}
                    </div>
                    {isReadFileToolCall(props.block.tool.name, props.block.tool.input)
                        ? renderReadTextResult(
                            parsed.output.trim(),
                            extractReadPathFromInput(props.block.tool.input),
                            props.presentation,
                            props.block.tool.nativeKind === 'agy-numbered-read'
                        )
                        : renderText(parsed.output.trim(), { mode: 'code', language: 'text', presentation: props.presentation })}
                    <RawJsonDevOnly value={result} presentation={props.presentation} />
                </>
            )
        }
    }

    const text = extractTextFromResult(result)
    if (text) {
        return (
            <>
                {isReadFileToolCall(props.block.tool.name, props.block.tool.input)
                    ? (() => {
                        const unwrapped = unwrapOpencodeReadOutput(text)
                        return renderReadTextResult(
                            unwrapped.body,
                            unwrapped.path ?? extractReadPathFromInput(props.block.tool.input),
                            props.presentation,
                            unwrapped.isOpencodeRead || props.block.tool.nativeKind === 'agy-numbered-read'
                        )
                    })()
                    : renderText(text, { mode: 'auto', presentation: props.presentation })}
                {typeof result === 'object' ? <RawJsonDevOnly value={result} presentation={props.presentation} /> : null}
            </>
        )
    }

    if (typeof result === 'string') {
        return renderText(result, { mode: 'auto', presentation: props.presentation })
    }

    return <CodeBlock code={safeStringify(result)} language="json" title="JSON" {...resultCodeBlockProps(props.presentation)} />
}

const toolResultViewRegistry: Record<string, ToolViewComponent> = {
    Task: MarkdownResultView,
    Bash: TerminalResultView,
    Glob: LineListResultView,
    Grep: LineListResultView,
    LS: LineListResultView,
    Read: ReadResultView,
    read: ReadResultView,
    Edit: MutationResultView,
    MultiEdit: MutationResultView,
    Write: MutationResultView,
    WebFetch: MarkdownResultView,
    WebSearch: MarkdownResultView,
    NotebookRead: ReadResultView,
    NotebookEdit: MutationResultView,
    TodoWrite: TodoWriteResultView,
    CodexBash: TerminalResultView,
    CodexReasoning: CodexReasoningResultView,
    CodexPatch: CodexPatchResultView,
    CodexDiff: CodexDiffResultView,
    CodexAgent: CodexAgentResultView,
    Skill: SkillResultView,
    spawn_agent: CodexAgentResultView,
    send_input: CodexAgentResultView,
    send_message: CodexAgentResultView,
    resume_agent: CodexAgentResultView,
    followup_task: CodexAgentResultView,
    wait_agent: CodexAgentResultView,
    close_agent: CodexAgentResultView,
    interrupt_agent: CodexAgentResultView,
    list_agents: CodexAgentResultView,
    AskUserQuestion: AskUserQuestionResultView,
    ExitPlanMode: MarkdownResultView,
    ask_user_question: AskUserQuestionResultView,
    exit_plan_mode: MarkdownResultView
}

const GoalResultView: ToolViewComponent = (props) => {
    // Goal results retain their metadata and raw JSON in trace rows too.
    return props.block.tool.state === 'completed' && parseGoalToolResult(props.block.tool.result)
        ? <GoalView {...props} presentation="expanded" />
        : <GenericResultView {...props} />
}

// Skill, todowrite, patch and question deliberately stay unaliased: their
// dedicated views read Claude-shaped input or result fields.
export function getToolResultViewComponent(toolName: string, block?: ToolCallBlock): ToolViewComponent {
    if (isGoalToolName(toolName)) return GoalResultView
    if (toolName.startsWith('mcp__')) {
        return GenericResultView
    }
    const resolved = toolResultViewRegistry[toolName]
        ?? toolResultViewRegistry[resolveToolNameAlias(toolName)]
    if (resolved) return resolved
    // Generic markdown would collapse the output lines and autolink file
    // names; shell output reads as a terminal code block instead.
    if (block && isTerminalToolBlock(block)) {
        return toolResultViewRegistry.Bash ?? GenericResultView
    }
    return GenericResultView
}

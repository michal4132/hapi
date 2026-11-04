import { isObject, safeStringify } from '@hapi/protocol'

export function parseToolUseError(message: string): { isToolUseError: boolean; errorMessage: string | null } {
    const regex = /<tool_use_error>(.*?)<\/tool_use_error>/s
    const match = message.match(regex)

    if (match) {
        return {
            isToolUseError: true,
            errorMessage: typeof match[1] === 'string' ? match[1].trim() : ''
        }
    }

    return { isToolUseError: false, errorMessage: null }
}

function extractTextFromContentBlock(block: unknown): string | null {
    if (typeof block === 'string') return block
    if (!isObject(block)) return null
    if (block.type === 'text' && typeof block.text === 'string') return block.text
    if (typeof block.text === 'string') return block.text
    return null
}

export function extractTextFromResult(result: unknown, depth: number = 0): string | null {
    if (depth > 2) return null
    if (result === null || result === undefined) return null
    if (typeof result === 'string') {
        const toolUseError = parseToolUseError(result)
        return toolUseError.isToolUseError ? (toolUseError.errorMessage ?? '') : result
    }

    if (Array.isArray(result)) {
        const parts = result
            .map(extractTextFromContentBlock)
            .filter((part): part is string => typeof part === 'string' && part.length > 0)
        return parts.length > 0 ? parts.join('\n') : null
    }

    if (!isObject(result)) return null

    if (typeof result.content === 'string') return result.content
    if (typeof result.text === 'string') return result.text
    if (typeof result.output === 'string') return result.output
    if (typeof result.error === 'string') return result.error
    if (typeof result.message === 'string') return result.message

    const contentArray = Array.isArray(result.content) ? result.content : null
    if (contentArray) {
        const parts = contentArray
            .map(extractTextFromContentBlock)
            .filter((part): part is string => typeof part === 'string' && part.length > 0)
        return parts.length > 0 ? parts.join('\n') : null
    }

    const nestedOutput = isObject(result.output) ? result.output : null
    if (nestedOutput) {
        if (typeof nestedOutput.content === 'string') return nestedOutput.content
        if (typeof nestedOutput.text === 'string') return nestedOutput.text
    }

    const nestedError = isObject(result.error) ? result.error : null
    if (nestedError) {
        if (typeof nestedError.message === 'string') return nestedError.message
        if (typeof nestedError.error === 'string') return nestedError.error
    }

    const nestedResult = isObject(result.result) ? result.result : null
    if (nestedResult) {
        const nestedText = extractTextFromResult(nestedResult, depth + 1)
        if (nestedText) return nestedText
    }

    const nestedData = isObject(result.data) ? result.data : null
    if (nestedData) {
        const nestedText = extractTextFromResult(nestedData, depth + 1)
        if (nestedText) return nestedText
    }

    return null
}

interface CodexBashOutput {
    exitCode: number | null
    wallTime: string | null
    output: string
}

export function extractCodexBashDisplay(result: unknown): { stdout: string | null; stderr: string | null; exitCode: number | null; status: string | null } | null {
    if (!isObject(result)) return null
    const nestedOutput = isObject(result.output) ? result.output : null
    const stdout = typeof result.stdout === 'string'
        ? result.stdout
        : typeof result.output === 'string'
            ? result.output
            : typeof nestedOutput?.stdout === 'string' ? nestedOutput.stdout : null
    const stderr = typeof result.stderr === 'string' ? result.stderr
        : typeof nestedOutput?.stderr === 'string' ? nestedOutput.stderr : null
    const exitCode = typeof result.exit_code === 'number'
        ? result.exit_code
        : typeof result.exitCode === 'number'
            ? result.exitCode
            : null
    const status = typeof result.status === 'string' ? result.status : null
    if (stdout === null && stderr === null && exitCode === null && status === null) return null
    return { stdout, stderr, exitCode, status }
}

export function parseCodexBashOutput(text: string): CodexBashOutput | null {
    const exitMatch = text.match(/^Exit code:\s*(\d+)/m)
    const wallMatch = text.match(/^Wall time:\s*(.+)$/m)
    const outputMatch = text.match(/^Output:\n([\s\S]*)$/m)

    if (!exitMatch && !wallMatch && !outputMatch) return null

    return {
        exitCode: exitMatch ? parseInt(exitMatch[1], 10) : null,
        wallTime: wallMatch ? wallMatch[1].trim() : null,
        output: outputMatch ? outputMatch[1] : text
    }
}

export function terminalOutput(result: unknown): { streams: { name: string; text: string }[]; exitCode: number | null } {
    const display = extractCodexBashDisplay(result)
    if (display) {
        const streams = []
        if (display.stdout) streams.push({ name: 'stdout', text: display.stdout })
        if (display.stderr) streams.push({ name: 'stderr', text: display.stderr })
        if (streams.length === 0) {
            const message = extractTextFromResult(result)
            if (message) streams.push({ name: 'stdout', text: message })
        }
        return { streams, exitCode: display.exitCode }
    }
    const text = extractTextFromResult(result)
    // Keep legacy transcripts intact, including their exit status and timing.
    return {
        streams: result == null ? [] : [{ name: 'stdout', text: text ?? safeStringify(result) }],
        exitCode: null,
    }
}

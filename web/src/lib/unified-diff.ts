import type { diffLines } from 'diff'

type DiffLine = {
    text: string
    kind: 'context' | 'added' | 'removed' | 'meta'
    oldNumber?: number
    newNumber?: number
}

export function splitDiffLines(text: string): string[] {
    if (text.length === 0) return []
    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') {
        lines.pop()
    }
    return lines
}

export function countChangedLines(parts: ReturnType<typeof diffLines>, kind: 'added' | 'removed') {
    return parts.reduce((sum, part) => {
        if ((kind === 'added' && !part.added) || (kind === 'removed' && !part.removed)) {
            return sum
        }
        return sum + splitDiffLines(part.value).length
    }, 0)
}

/** Build an added/deleted file patch without losing its final-newline state. */
export function fullFileDiff(content: string, kind: 'add' | 'delete'): string {
    if (content === '') return ''
    const lines = splitDiffLines(content)
    const trailingNewline = content.endsWith('\n')
    const header = kind === 'add' ? `@@ -0,0 +1,${lines.length} @@` : `@@ -1,${lines.length} +0,0 @@`
    return [header, ...lines.map(line => `${kind === 'add' ? '+' : '-'}${line}`),
        ...(!trailingNewline ? ['\\ No newline at end of file'] : [])].join('\n')
}

export function parseUnifiedDiffLines(diff: string, showFileHeaders = false): DiffLine[] {
    const lines = splitDiffLines(diff)
    let oldNumber = 0
    let newNumber = 0
    let oldRemaining = 0
    let newRemaining = 0
    let unlocated = false

    return lines.map((text): DiffLine => {
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
        if (hunk) {
            oldNumber = Number(hunk[1])
            newNumber = Number(hunk[3])
            oldRemaining = Number(hunk[2] ?? 1)
            newRemaining = Number(hunk[4] ?? 1)
            unlocated = false
        } else if (/^@@(?: |$)/.test(text)) {
            // apply_patch uses context anchors without source line numbers.
            unlocated = true
        } else if (text.startsWith('\\')) {
            // A missing-newline marker consumes neither side of a hunk.
        } else if (unlocated || oldRemaining > 0 || newRemaining > 0) {
            if (text.startsWith('+')) {
                newRemaining--
                return { text, kind: 'added', newNumber: unlocated ? undefined : newNumber++ }
            }
            if (text.startsWith('-')) {
                oldRemaining--
                return { text, kind: 'removed', oldNumber: unlocated ? undefined : oldNumber++ }
            }
            if (text.startsWith(' ') || (unlocated && text === '')) {
                oldRemaining--
                newRemaining--
                return { text, kind: 'context', oldNumber: unlocated ? undefined : oldNumber++, newNumber: unlocated ? undefined : newNumber++ }
            }
            oldRemaining = 0
            newRemaining = 0
            unlocated = false
        }
        return { text, kind: 'meta' }
    }).filter((line) => (
        // The file card already identifies the path. Preserve other metadata.
        showFileHeaders || line.kind !== 'meta' || !/^(diff --(?:git|cc|combined) |index |--- |\+\+\+ )/.test(line.text)
    ))
}

export function unifiedDiffCounts(diff: string): { added: number; removed: number } {
    const counts = { added: 0, removed: 0 }
    for (const line of parseUnifiedDiffLines(diff)) {
        if (line.kind === 'added') counts.added++
        if (line.kind === 'removed') counts.removed++
    }
    return counts
}

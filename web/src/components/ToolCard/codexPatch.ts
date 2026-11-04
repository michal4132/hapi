import { isObject } from '@hapi/protocol'
import { getInputStringAny } from '@/lib/toolInputUtils'
import { fullFileDiff } from '@/lib/unified-diff'

export type CodexPatchFile = { path: string; diff: string | null; movePath: string | null }

const hookFileHeader = /^\*\*\* (Add|Update|Delete) File: (.+)$/m

/** Nested code-mode hooks record the original apply_patch input. */
function hookPatchChanges(patch: string): CodexPatchFile[] {
    const changes: CodexPatchFile[] = []
    let current: { path: string; kind: string; lines: string[]; movePath: string | null } | null = null
    const flush = () => {
        if (!current) return
        const { path, kind, lines, movePath } = current
        let diff: string | null = null
        if (kind === 'Add') {
            const content = lines.filter(line => line.startsWith('+')).map(line => line.slice(1))
            diff = fullFileDiff(content.length ? content.join('\n') + '\n' : '', 'add')
        } else if (kind === 'Update') {
            const body = lines.join('\n')
            diff = body.trim() ? (/^@@(?: |$)/.test(lines[0] ?? '') ? body : `@@\n${body}`) : ''
        }
        changes.push({ path, diff, movePath })
        current = null
    }
    for (const line of patch.split('\n')) {
        const header = hookFileHeader.exec(line)
        if (header) {
            flush()
            current = { path: header[2].trim(), kind: header[1], lines: [], movePath: null }
        } else if (line === '*** End Patch') {
            flush()
        } else if (current && line.startsWith('*** Move to: ')) {
            current.movePath = line.slice('*** Move to: '.length).trim()
        } else if (current && line !== '*** End of File') {
            current.lines.push(line)
        }
    }
    flush()
    return changes
}

function recordedFile(path: string, value: unknown, hook?: CodexPatchFile): CodexPatchFile {
    const change = isObject(value) ? value : {}
    const kind = isObject(change.kind) ? change.kind.type : change.kind ?? change.type
    const movePath = getInputStringAny(change.kind, ['move_path', 'movePath'])
        ?? getInputStringAny(change, ['move_path', 'movePath']) ?? hook?.movePath ?? null
    let diff: string | null = null
    if (typeof change.unified_diff === 'string') {
        diff = change.unified_diff
    } else if (kind === 'add' || kind === 'delete') {
        const content = typeof change.content === 'string' ? change.content : change.diff
        if (typeof content === 'string') diff = fullFileDiff(content, kind)
    } else if (typeof change.diff === 'string') {
        diff = change.diff
    }
    return { path, diff: diff ?? hook?.diff ?? null, movePath }
}

/** App-server entries keep their order, including repeated paths. Legacy events use a path map. */
function recordedEntries(changes: unknown): [string, unknown][] {
    if (!isObject(changes)) return []
    if (Array.isArray(changes)) {
        return changes.flatMap((change): [string, unknown][] => {
            const path = getInputStringAny(change, ['path', 'file', 'filePath', 'file_path'])
            return path ? [[path, change]] : []
        })
    }
    return Object.entries(changes)
}

export function codexPatchFiles(input: unknown): CodexPatchFile[] {
    if (!isObject(input)) return []
    const entries = recordedEntries(input.changes)
    const hook = typeof input.patch === 'string' ? hookPatchChanges(input.patch) : []
    if (!hook.length) return entries.map(([path, value]) => recordedFile(path, value))
    if (!entries.length) return hook
    // Index the fallbacks in reverse so each operation consumes its next hunk in O(1).
    const byPath = new Map<string, CodexPatchFile[]>()
    for (let i = hook.length - 1; i >= 0; i--) {
        const file = hook[i]
        const group = byPath.get(file.path)
        if (group) group.push(file)
        else byPath.set(file.path, [file])
    }
    if (Array.isArray(input.changes) || byPath.size === hook.length) {
        return entries.map(([path, value]) => recordedFile(path, value, byPath.get(path)?.pop()))
    }
    // A path-keyed record may summarize multiple operations with one combined
    // diff. Only the original patch attributes the individual hunks in order.
    const records = new Map(entries)
    const files = hook.filter(file => records.has(file.path)).map(file => (
        byPath.get(file.path)!.length > 1 ? file : recordedFile(file.path, records.get(file.path), file)
    ))
    for (const [path, value] of entries) {
        if (!byPath.has(path)) files.push(recordedFile(path, value))
    }
    return files
}

/** A card header only needs distinct paths. Avoid formatting diff bodies while it is collapsed. */
export function codexPatchPaths(input: unknown): string[] {
    if (!isObject(input)) return []
    const paths = recordedEntries(input.changes).map(([path]) => path)
    if (!paths.length && typeof input.patch === 'string') {
        for (const header of input.patch.matchAll(new RegExp(hookFileHeader.source, 'gm'))) paths.push(header[2].trim())
    }
    return [...new Set(paths)]
}

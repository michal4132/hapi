import { isObject } from '@hapi/protocol'
import { diffLines } from 'diff'
import { countChangedLines, unifiedDiffCounts } from '@/lib/unified-diff'

export function editLineCounts(input: unknown): { added: number; removed: number } | null {
    if (!isObject(input)) return null
    if (typeof input.old_string === 'string' && typeof input.new_string === 'string') {
        const parts = diffLines(input.old_string, input.new_string)
        return { added: countChangedLines(parts, 'added'), removed: countChangedLines(parts, 'removed') }
    }
    if (typeof input.unified_diff === 'string') {
        return unifiedDiffCounts(input.unified_diff)
    }
    return null
}

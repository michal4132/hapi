import { describe, expect, it } from 'vitest'
import { commandPreview } from './commandPreview'
import { editLineCounts } from './editLineCounts'

describe('tool summaries', () => {
    it('unwraps an explicit shell invocation without losing the script', () => {
        expect(commandPreview({ command: ['/bin/bash', '-lc', 'git status && bun test'] })).toBe('git status && bun test')
        expect(commandPreview({ command: "/bin/bash -lc 'bun test'" })).toBe('bun test')
        expect(commandPreview({ cmd: 'bun test' })).toBe('bun test')
        expect(commandPreview({ command: ['git', 'log', '-3'] })).toBe('git log -3')
    })
    it('keeps ambiguous shell arguments intact', () => {
        expect(commandPreview({ command: ['bash', '-c', 'echo "$1"', 'name', 'value'] })).toBe('bash -c echo "$1" name value')
        expect(commandPreview({})).toBeNull()
    })
    it('counts only changed edit lines', () => {
        expect(editLineCounts({ old_string: 'same\nold\n', new_string: 'same\nnew\nextra\n' })).toEqual({ added: 2, removed: 1 })
        expect(editLineCounts({ unified_diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n' })).toEqual({ added: 1, removed: 1 })
        expect(editLineCounts({})).toBeNull()
    })
    it('counts context-anchored patches without counting file headers', () => {
        const unified_diff = '--- a/x\n+++ b/x\n@@\n-old\n+new\n+extra\n'
        expect(editLineCounts({ unified_diff })).toEqual({ added: 2, removed: 1 })
    })
    it('keeps subsequent file headers out of the line counts', () => {
        const unified_diff = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-before\n+after\n'
        expect(editLineCounts({ unified_diff })).toEqual({ added: 2, removed: 2 })
    })
})

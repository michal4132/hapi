import { describe, expect, it } from 'vitest'
import { codexPatchFiles } from './codexPatch'
import { unifiedDiffCounts } from '@/lib/unified-diff'

describe('recorded Codex patch content', () => {
    it('keeps update hunks intact and treats new-file content as additions', () => {
        const diff = '@@ -12,2 +20,2 @@\n context\n-old\n+new\n@@ -100 +108 @@\n---old\n+++new\n'
        const changes = codexPatchFiles({ changes: [
            { path: '/repo/updated.ts', kind: { type: 'update' }, diff },
            { path: '/repo/added.ts', kind: { type: 'add' }, diff: '@@ literal source\n+literal plus\n\n' },
        ] })
        expect(changes[0].diff).toBe(diff)
        expect(unifiedDiffCounts(changes[0].diff!)).toEqual({ added: 2, removed: 2 })
        expect(changes[1].diff).toBe('@@ -0,0 +1,3 @@\n+@@ literal source\n++literal plus\n+')
        expect(unifiedDiffCounts(changes[1].diff!)).toEqual({ added: 3, removed: 0 })
    })

    it('reads path-keyed patches, deleted content, moves, and missing final newlines', () => {
        const changes = codexPatchFiles({ changes: {
            'old.ts': { type: 'update', move_path: 'new.ts', unified_diff: '@@ -1 +1 @@\n-a\n+b' },
            'deleted.ts': { type: 'delete', content: 'one\ntwo' },
        } })
        expect(changes[0]).toEqual({ path: 'old.ts', movePath: 'new.ts', diff: '@@ -1 +1 @@\n-a\n+b' })
        expect(changes[1].diff).toBe('@@ -1,2 +0,0 @@\n-one\n-two\n\\ No newline at end of file')
        expect(unifiedDiffCounts(changes[1].diff!)).toEqual({ added: 0, removed: 2 })
    })

    it('reads code-mode apply_patch contents when the file map only records kinds', () => {
        const changes = codexPatchFiles({
            changes: { 'a.ts': { kind: 'update' }, 'b.ts': { kind: 'add' }, 'c.ts': { kind: 'delete' } },
            patch: ['*** Begin Patch', '*** Update File: a.ts', '*** Move to: moved.ts', '@@', '-old', '+new',
                '@@ function example', ' context', '-tail', '+next', '*** End of File',
                '*** Add File: b.ts', '+created', '+', '*** Delete File: c.ts', '*** End Patch'].join('\n'),
        })
        expect(changes[0]).toEqual({ path: 'a.ts', movePath: 'moved.ts', diff: '@@\n-old\n+new\n@@ function example\n context\n-tail\n+next' })
        expect(unifiedDiffCounts(changes[0].diff!)).toEqual({ added: 2, removed: 2 })
        expect(changes[1].diff).toBe('@@ -0,0 +1,2 @@\n+created\n+')
        expect(changes[2].diff).toBeNull()
    })

    it('keeps individual hook hunks when path-keyed metadata represents the net change', () => {
        const patch = ['*** Begin Patch', '*** Update File: a.ts', '@@', '-one', '+two',
            '*** Add File: b.ts', '+added', '*** Update File: a.ts', '@@', '-two', '+three', '*** End Patch'].join('\n')
        const changes = { 'a.ts': { unified_diff: '@@\n-one\n+three' }, 'b.ts': { kind: 'add' } }
        const expected = [
            { path: 'a.ts', diff: '@@\n-one\n+two', movePath: null },
            { path: 'b.ts', diff: '@@ -0,0 +1,1 @@\n+added', movePath: null },
            { path: 'a.ts', diff: '@@\n-two\n+three', movePath: null },
        ]
        expect(codexPatchFiles({ patch })).toEqual(expected)
        expect(codexPatchFiles({ changes, patch })).toEqual(expected)
        expect(codexPatchFiles({ changes: [{ path: 'b.ts' }, { path: 'a.ts' }, { path: 'a.ts' }], patch }))
            .toEqual([expected[1], expected[0], expected[2]])
    })

    it('distinguishes missing historical content from an empty diff', () => {
        expect(codexPatchFiles({ changes: [
            { path: 'missing.ts', kind: { type: 'update' } },
            { path: 'empty.ts', kind: { type: 'update' }, diff: '' },
        ] }).map(change => change.diff)).toEqual([null, ''])
    })
})

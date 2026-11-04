import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { UnifiedDiff } from './UnifiedDiff'

function numbers(text: string) {
    const row = screen.getByText(text).parentElement!
    return Array.from(row.querySelectorAll('span')).map((span) => span.textContent)
}

describe('UnifiedDiff', () => {
    it('renders apply_patch context anchors without inventing line numbers', () => {
        render(<UnifiedDiff wrap diff={'@@\n-old\n+new\n@@ function example\n context\n-tail\n+next'} />)
        expect(numbers('-old')).toEqual(['', ''])
        expect(numbers('+next')).toEqual(['', ''])
        expect(screen.getByText('-old').parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
        expect(screen.getByText('+next').parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
    })
    it('marks source whitespace but not patch prefixes or metadata', () => {
        localStorage.setItem('hapi-show-whitespace', '1')
        try {
            const { container } = render(<UnifiedDiff wrap diff={'@@ -1 +1 @@\n-\told \n+ new  \n'} />)
            expect(container.querySelectorAll('[data-whitespace="space"]')).toHaveLength(4)
            expect(container.querySelectorAll('[data-whitespace="tab"]')).toHaveLength(1)
            const code = Array.from(container.querySelectorAll('code'))
            expect(code.map((el) => el.textContent)).toEqual(['@@ -1 +1 @@', '-\told ', '+ new  '])
            expect(code[0].querySelector('[data-whitespace]')).toBeNull()
        } finally {
            localStorage.removeItem('hapi-show-whitespace')
        }
    })

    it('preserves hunk offsets, context, and missing-newline markers', () => {
        render(<UnifiedDiff wrap={false} diff={[
            '--- a/test.ts', '+++ b/test.ts', '@@ -12,2 +20,2 @@ function example()',
            ' context', '-old', '\\ No newline at end of file', '+new',
            '@@ -100 +108 @@', '-second old', '+second new', '',
        ].join('\n')} />)

        expect(numbers('context')).toEqual(['12', '20'])
        expect(numbers('-old')).toEqual(['13', ''])
        expect(numbers('+new')).toEqual(['', '21'])
        expect(numbers('-second old')).toEqual(['100', ''])
        expect(numbers('+second new')).toEqual(['', '108'])
        expect(screen.queryByText('+++ b/test.ts')).not.toBeInTheDocument()
        expect(numbers('\\ No newline at end of file')).toEqual(['', ''])
    })

    it('treats +++ and --- inside hunks as source changes, not file headers', () => {
        render(<UnifiedDiff wrap={false} diff={'@@ -1 +1 @@\n---old\n+++new\n'} />)
        expect(numbers('---old')).toEqual(['1', ''])
        expect(numbers('+++new')).toEqual(['', '1'])
        expect(screen.getByText('+++new').parentElement).toHaveClass('bg-[var(--app-diff-added-bg)]')
        expect(screen.getByText('---old').parentElement).toHaveClass('bg-[var(--app-diff-removed-bg)]')
    })

    it('handles added/deleted files and metadata-only patches', () => {
        render(<UnifiedDiff wrap diff={[
            '@@ -0,0 +1 @@', '+created', '@@ -5 +0,0 @@', '-deleted',
            'old mode 100644', 'new mode 100755', 'Binary files a/image.png and b/image.png differ',
        ].join('\n')} />)
        expect(numbers('+created')).toEqual(['', '1'])
        expect(numbers('-deleted')).toEqual(['5', ''])
        expect(numbers('old mode 100644')).toEqual(['', ''])
        expect(screen.getByText('Binary files a/image.png and b/image.png differ')).toBeVisible()
        expect(screen.getByText('+created')).toHaveClass('whitespace-pre-wrap', 'break-words')
    })

    it('keeps combined conflict patches readable without inventing two-way line numbers', () => {
        render(<UnifiedDiff wrap={false} diff={'diff --cc test.ts\n@@@ -1,1 -1,1 +1,1 @@@\n++conflict\n'} />)
        expect(numbers('++conflict')).toEqual(['', ''])
        expect(screen.getByText('++conflict')).toHaveClass('whitespace-pre')
    })
})

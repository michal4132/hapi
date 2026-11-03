import { Whitespace } from '@/components/Whitespace'
import { useShowWhitespace } from '@/hooks/useShowWhitespace'
import { useMemo } from 'react'

type DiffLine = {
    text: string
    kind: 'context' | 'added' | 'removed' | 'meta'
    oldNumber?: number
    newNumber?: number
}

function parseLines(diff: string): DiffLine[] {
    const lines = diff.split('\n')
    if (lines.at(-1) === '') lines.pop()
    let oldNumber = 0
    let newNumber = 0
    let oldRemaining = 0
    let newRemaining = 0

    return lines.map((text): DiffLine => {
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
        if (hunk) {
            oldNumber = Number(hunk[1])
            newNumber = Number(hunk[3])
            oldRemaining = Number(hunk[2] ?? 1)
            newRemaining = Number(hunk[4] ?? 1)
        } else if (text.startsWith('\\')) {
            // A missing-newline marker consumes neither side of a hunk.
        } else if (oldRemaining > 0 || newRemaining > 0) {
            if (text.startsWith('+')) {
                newRemaining--
                return { text, kind: 'added', newNumber: newNumber++ }
            }
            if (text.startsWith('-')) {
                oldRemaining--
                return { text, kind: 'removed', oldNumber: oldNumber++ }
            }
            if (text.startsWith(' ')) {
                oldRemaining--
                newRemaining--
                return { text, kind: 'context', oldNumber: oldNumber++, newNumber: newNumber++ }
            }
            oldRemaining = 0
            newRemaining = 0
        }
        return { text, kind: 'meta' }
    }).filter((line) => (
        // The file card already identifies the path. Keep meaningful metadata
        // (renames, modes, binary notices), without repeating Git's boilerplate.
        line.kind !== 'meta' || !/^(diff --(?:git|cc|combined) |index |--- |\+\+\+ )/.test(line.text)
    ))
}

/** Render the patch itself so hunk offsets and metadata are preserved. */
export function UnifiedDiff(props: { diff: string; wrap: boolean }) {
    const { showWhitespace } = useShowWhitespace()
    const lines = useMemo(() => parseLines(props.diff), [props.diff])
    const numberWidth = useMemo(() => lines.reduce((width, line) => Math.max(
        width, String(Math.max(line.oldNumber ?? 0, line.newNumber ?? 0)).length,
    ), 2), [lines])

    return (
        <div className="max-w-full overflow-x-auto bg-[var(--app-code-bg)]">
            <div className={`font-mono text-xs leading-5 ${props.wrap ? 'w-full' : 'w-max min-w-full'}`}>
                {lines.map((line, index) => (
                    <div
                        key={index}
                        className={`grid gap-x-2 px-3 ${
                            line.kind === 'added' ? 'bg-[var(--app-diff-added-bg)] text-[var(--app-diff-added-text)]'
                                : line.kind === 'removed' ? 'bg-[var(--app-diff-removed-bg)] text-[var(--app-diff-removed-text)]'
                                    : line.kind === 'meta' ? 'bg-[var(--app-subtle-bg)] text-[var(--app-hint)]' : ''
                        }`}
                        style={{ gridTemplateColumns: `${numberWidth}ch ${numberWidth}ch minmax(0, 1fr)` }}
                    >
                        <span aria-hidden="true" className="select-none text-right text-[var(--app-hint)]">{line.oldNumber}</span>
                        <span aria-hidden="true" className="select-none text-right text-[var(--app-hint)]">{line.newNumber}</span>
                        <code className={props.wrap ? 'min-w-0 whitespace-pre-wrap break-words' : 'whitespace-pre'}>
                            {showWhitespace && line.kind !== 'meta' ? (
                                <>{line.text.slice(0, 1)}<Whitespace enabled>{line.text.slice(1)}</Whitespace></>
                            ) : line.text || ' '}
                        </code>
                    </div>
                ))}
            </div>
        </div>
    )
}

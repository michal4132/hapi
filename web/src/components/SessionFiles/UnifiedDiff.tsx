import { Whitespace } from '@/components/Whitespace'
import { useShowWhitespace } from '@/hooks/useShowWhitespace'
import { useMemo } from 'react'
import { parseUnifiedDiffLines } from '@/lib/unified-diff'

/** Render the patch itself so hunk offsets and metadata are preserved. */
export function UnifiedDiff(props: { diff: string; wrap: boolean; showFileHeaders?: boolean }) {
    const { showWhitespace } = useShowWhitespace()
    const lines = useMemo(() => parseUnifiedDiffLines(props.diff, props.showFileHeaders), [props.diff, props.showFileHeaders])
    const numberWidth = useMemo(() => lines.reduce((width, line) => Math.max(
        width, String(Math.max(line.oldNumber ?? 0, line.newNumber ?? 0)).length,
    ), 2), [lines])

    // Reserve the native scrollbar during layout. WebKit can add an overflow-auto
    // scrollbar to a long diff after its ancestors' heights have been computed.
    return (
        <div className={`code-scrollbar max-w-full bg-[var(--app-code-bg)] ${props.wrap ? 'overflow-x-hidden' : 'overflow-x-scroll'}`}>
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

import type { ReactNode } from 'react'

/** Shared composer geometry for the live editor and the settings layout preview. */
export function ComposerSurface(props: {
    children: ReactNode
    primaryAction: ReactNode
    expanded?: boolean
    fillPrimary?: boolean
    invalid?: boolean
}) {
    return (
        <div
            data-testid="composer-card"
            className={`flex min-w-0 overflow-hidden rounded-[20px] bg-[var(--app-secondary-bg)] ring-1 ring-inset ${props.invalid ? 'ring-red-500' : 'ring-[var(--app-border)] focus-within:ring-[var(--app-hint)]'} ${props.expanded ? 'min-h-0 flex-1' : ''}`}
        >
            <div className={`flex min-w-0 flex-1 flex-col ${props.expanded ? 'min-h-0' : ''}`}>
                {props.children}
            </div>
            <div className={props.fillPrimary !== false
                ? 'flex shrink-0 self-stretch items-stretch'
                : 'flex shrink-0 items-end self-stretch py-3 pr-3'}
            >
                {props.primaryAction}
            </div>
        </div>
    )
}

export function ComposerInputFrame(props: { children: ReactNode; expanded?: boolean; shortcutInput?: boolean }) {
    return (
        <div data-composer-shortcut-input={props.shortcutInput || undefined} className={`flex px-4 py-3 ${props.expanded ? 'min-h-0 flex-1 items-stretch' : 'min-h-12 items-center'}`}>
            {props.children}
        </div>
    )
}

export function ComposerToolbarRow(props: { children: ReactNode }) {
    return <div className="flex shrink-0 items-center gap-1.5 px-2 pb-2 [&_svg]:shrink-0">{props.children}</div>
}

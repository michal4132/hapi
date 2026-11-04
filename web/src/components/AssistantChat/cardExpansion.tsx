import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode, type SetStateAction } from 'react'

type Expansion = { id: string | null; claimed: boolean; scope?: string }
type CardExpansion = {
    expandedId: string | null
    setExpanded: (id: string, expanded: SetStateAction<boolean>) => void
    requestInitialExpansion: (id: string) => void
}

const CardExpansionContext = createContext<CardExpansion | null>(null)

/** One open sibling per level. Nest inside expanded bodies to keep ancestors open. */
export function ChatCardExpansionProvider({ children, scope }: { children: ReactNode; scope?: string }) {
    const [expansion, setExpansion] = useState<Expansion>({ id: null, claimed: false, scope })
    // Reset card selection without remounting the viewport and its scroll observers.
    if (expansion.scope !== scope) setExpansion({ id: null, claimed: false, scope })
    const setExpanded = useCallback((id: string, action: SetStateAction<boolean>) => {
        setExpansion(previous => {
            const open = typeof action === 'function' ? action(previous.id === id) : action
            const nextId = open ? id : previous.id === id ? null : previous.id
            return previous.claimed && previous.id === nextId ? previous : { ...previous, id: nextId, claimed: true }
        })
    }, [])
    const requestInitialExpansion = useCallback((id: string) => {
        // Detailed mode/plans/questions may request an initial opening. Only
        // the first wins; later mounts and streaming never replace user intent.
        setExpansion(previous => previous.claimed || previous.scope !== scope ? previous : { id, claimed: true, scope })
    }, [scope])
    const value = useMemo(() => ({ expandedId: expansion.id, setExpanded, requestInitialExpansion }),
        [expansion.id, setExpanded, requestInitialExpansion])
    return <CardExpansionContext.Provider value={value}>{children}</CardExpansionContext.Provider>
}

export function useChatCardExpansion(id: string, initiallyExpanded = false): [boolean, (action: SetStateAction<boolean>) => void] {
    const context = useContext(CardExpansionContext)
    if (!context) throw new Error('useChatCardExpansion requires ChatCardExpansionProvider')
    const { expandedId, requestInitialExpansion, setExpanded } = context
    useEffect(() => {
        if (initiallyExpanded) requestInitialExpansion(id)
    }, [id, initiallyExpanded, requestInitialExpansion])
    const update = useCallback((action: SetStateAction<boolean>) => {
        setExpanded(id, action)
    }, [id, setExpanded])
    return [expandedId === id, update]
}

/** Native details semantics with the same selection as button disclosures. */
export function ChatCardDetails({ children, title, className, summaryClassName, id }: {
    children: ReactNode
    title: ReactNode
    className?: string
    summaryClassName?: string
    id?: string
}) {
    const contentId = useId()
    const [open, setOpen] = useChatCardExpansion(`details:${id ?? contentId}`)
    return <details data-chat-card open={open} className={className}>
        <summary className={summaryClassName} aria-expanded={open} aria-controls={contentId}
            onClick={event => { event.preventDefault(); setOpen(value => !value) }}>
            {title}
        </summary>
        <div id={contentId}>
            <ChatCardExpansionProvider>{children}</ChatCardExpansionProvider>
        </div>
    </details>
}

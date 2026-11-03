import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import type { Terminal } from '@xterm/xterm'
import { useAppContext } from '@/lib/app-context'
import { useAppGoBack } from '@/hooks/useAppGoBack'
import { useSession } from '@/hooks/queries/useSession'
import { useTerminalSocket } from '@/hooks/useTerminalSocket'
import { useQuickKeyInput, QuickKeyRows, type QuickInput } from '@/components/QuickKeys/QuickKeys'
import { useLongPress } from '@/hooks/useLongPress'
import { useTranslation } from '@/lib/use-translation'
import { TerminalView } from '@/components/Terminal/TerminalView'
import { LoadingState } from '@/components/LoadingState'
import { Button } from '@/components/ui/button'
import { isRemoteTerminalSupported } from '@/utils/terminalSupport'
import {
    appendTerminalExcerptToComposerDraft,
    extractTerminalExcerpt,
} from '@/lib/terminal-composer'
import { PRESERVE_SESSION_SIDEBAR_SCROLL } from '@/lib/sessionNavigation'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog'
function BackIcon() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <polyline points="15 18 9 12 15 6" />
        </svg>
    )
}

function RetryIcon() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M20 6v6h-6" />
            <path d="M20 12a8 8 0 1 0-2.34 5.66" />
        </svg>
    )
}

function ConnectionIndicator(props: { status: 'idle' | 'connecting' | 'connected' | 'error' }) {
    const isConnected = props.status === 'connected'
    const isConnecting = props.status === 'connecting'
    const label = isConnected ? 'Connected' : isConnecting ? 'Connecting' : 'Offline'
    const colorClass = isConnected
        ? 'bg-emerald-500'
        : isConnecting
          ? 'bg-amber-400 animate-pulse'
          : 'bg-[var(--app-hint)]'

    return (
        <div className="flex items-center" aria-label={label} title={label} role="status">
            <span className={`h-2.5 w-2.5 rounded-full ${colorClass}`} />
        </div>
    )
}

type DirectKeyPage = 'control' | 'navigation' | 'shell' | 'symbols'

const COMPACT_TERMINAL_QUERY = '(max-width: 640px), (pointer: coarse)'

function useCompactTerminalControls(): boolean {
    const [compact, setCompact] = useState(
        () => typeof window !== 'undefined' && window.matchMedia(COMPACT_TERMINAL_QUERY).matches
    )

    useEffect(() => {
        const media = window.matchMedia(COMPACT_TERMINAL_QUERY)
        const update = () => setCompact(media.matches)
        update()
        media.addEventListener('change', update)
        return () => media.removeEventListener('change', update)
    }, [])

    return compact
}

const EXIT_NAVIGATION_DELAY_MS = 700

const DIRECT_KEY_PAGE_IDS: DirectKeyPage[] = ['control', 'navigation', 'shell', 'symbols']

const COMPACT_DIRECT_INPUTS: Record<DirectKeyPage, QuickInput[]> = {
    control: [
        { label: 'Esc', sequence: '\u001b', description: 'Escape' },
        { label: 'Tab', sequence: '\t', description: 'Tab' },
        { label: '⇧Tab', sequence: '\u001b[Z', description: 'Shift Tab' },
        { label: 'Ctrl', description: 'Control', modifier: 'ctrl' },
        { label: 'Alt', description: 'Alternate', modifier: 'alt' },
        { label: 'Space', sequence: ' ', description: 'Space' },
        { label: 'Enter', sequence: '\r', description: 'Enter' },
        { label: 'Ctrl+C', sequence: '\u0003', description: 'Interrupt process' },
        { label: 'Ctrl+D', sequence: '\u0004', description: 'End of input' },
        { label: 'Ctrl+Z', sequence: '\u001a', description: 'Suspend process' },
        { label: 'Ctrl+L', sequence: '\u000c', description: 'Clear screen' },
        // Dedicated: sticky Ctrl + softkey is flaky on mobile IME (Jed save = C-x C-s).
        { label: 'Ctrl+X', sequence: '\u0018', description: 'Cancel / prefix (C-x)' },
        { label: 'Ctrl+S', sequence: '\u0013', description: 'XOFF / search / save (C-s)' },
    ],
    navigation: [
        { label: '←', sequence: '\u001b[D', description: 'Arrow left' },
        { label: '↑', sequence: '\u001b[A', description: 'Arrow up' },
        { label: '↓', sequence: '\u001b[B', description: 'Arrow down' },
        { label: '→', sequence: '\u001b[C', description: 'Arrow right' },
        { label: 'Home', sequence: '\u001b[H', description: 'Home' },
        { label: 'End', sequence: '\u001b[F', description: 'End' },
        { label: 'PgUp', sequence: '\u001b[5~', description: 'Page up' },
        { label: 'PgDn', sequence: '\u001b[6~', description: 'Page down' },
        { label: '⌫', sequence: '\u007f', description: 'Backspace' },
        { label: 'Del', sequence: '\u001b[3~', description: 'Delete' },
        { label: 'Ctrl+A', sequence: '\u0001', description: 'Line start' },
        { label: 'Ctrl+E', sequence: '\u0005', description: 'Line end' },
    ],
    shell: [
        { label: '/', sequence: '/', description: 'Forward slash' },
        { label: '-', sequence: '-', description: 'Hyphen' },
        { label: '|', sequence: '|', description: 'Pipe' },
        { label: '~', sequence: '~', description: 'Tilde' },
        { label: '$', sequence: '$', description: 'Dollar sign' },
        { label: '.', sequence: '.', description: 'Period' },
        { label: '..', sequence: '..', description: 'Parent directory' },
        { label: '\\', sequence: '\\', description: 'Backslash' },
        { label: '&', sequence: '&', description: 'Ampersand' },
        { label: ';', sequence: ';', description: 'Semicolon' },
        { label: '>', sequence: '>', description: 'Redirect output' },
        { label: '>>', sequence: '>>', description: 'Append output' },
    ],
    symbols: [
        { label: '_', sequence: '_', description: 'Underscore' },
        { label: '"', sequence: '"', description: 'Double quote' },
        { label: "'", sequence: "'", description: 'Single quote' },
        { label: '`', sequence: '`', description: 'Backtick' },
        { label: '(', sequence: '(', description: 'Left parenthesis' },
        { label: ')', sequence: ')', description: 'Right parenthesis' },
        { label: '[', sequence: '[', description: 'Left bracket' },
        { label: ']', sequence: ']', description: 'Right bracket' },
        { label: '{', sequence: '{', description: 'Left brace' },
        { label: '}', sequence: '}', description: 'Right brace' },
        { label: '=', sequence: '=', description: 'Equals' },
        { label: ':', sequence: ':', description: 'Colon' },
    ],
}

const COMPACT_PRIMARY_DIRECT_INPUTS = [
    COMPACT_DIRECT_INPUTS.control[0], // Esc
    COMPACT_DIRECT_INPUTS.control[1], // Tab
    COMPACT_DIRECT_INPUTS.control[3], // Ctrl
    COMPACT_DIRECT_INPUTS.control[7], // Ctrl+C
    COMPACT_DIRECT_INPUTS.navigation[1], // Up
    COMPACT_DIRECT_INPUTS.navigation[2], // Down
]

function QuickKeyButton(props: {
    input: QuickInput
    disabled: boolean
    isActive: boolean
    onPress: (sequence: string) => void
    onToggleModifier: (modifier: 'ctrl' | 'alt') => void
    compact?: boolean
}) {
    const { input, disabled, isActive, onPress, onToggleModifier, compact = false } = props
    const modifier = input.modifier
    const popupSequence = input.popup?.sequence
    const popupDescription = input.popup?.description
    const hasPopup = Boolean(popupSequence)
    const handleClick = useCallback(() => {
        if (modifier) {
            onToggleModifier(modifier)
            return
        }
        onPress(input.sequence ?? '')
    }, [modifier, onToggleModifier, onPress, input.sequence])

    const longPressHandlers = useLongPress({
        onLongPress: () => {
            if (popupSequence && !modifier) {
                onPress(popupSequence)
            }
        },
        onClick: handleClick,
        disabled,
        interaction: 'touch-only-native-click',
        longPressEnabled: !modifier && hasPopup,
    })

    return (
        <button
            type="button"
            {...longPressHandlers}
            disabled={disabled}
            aria-pressed={modifier ? isActive : undefined}
            className={`${compact ? 'h-9 min-w-0 w-full rounded-md border border-[var(--app-border)]' : 'flex-1 border-l border-[var(--app-border)] first:border-l-0'} px-2 py-1.5 text-xs font-medium text-[var(--app-fg)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-button)] focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent active:bg-[var(--app-subtle-bg)] sm:px-3 sm:text-sm ${
                isActive ? 'bg-[var(--app-link)] text-[var(--app-bg)]' : 'hover:bg-[var(--app-subtle-bg)]'
            }`}
            aria-label={input.description}
            title={popupDescription ? `${input.description} (long press: ${popupDescription})` : input.description}
        >
            {input.label}
        </button>
    )
}

export default function TerminalPage() {
    const { t } = useTranslation()
    const compactControls = useCompactTerminalControls()
    const { sessionId } = useParams({ from: '/sessions/$sessionId/terminal' })
    const navigate = useNavigate()
    const { api, token, baseUrl } = useAppContext()
    const goBack = useAppGoBack()
    const { session } = useSession(api, sessionId)
    const terminalSupported = isRemoteTerminalSupported(session?.metadata)
    // One runner-owned shell per session, discoverable from every device.
    const terminalId = `user-${sessionId}`
    const terminalRef = useRef<Terminal | null>(null)
    const inputDisposableRef = useRef<{ dispose: () => void } | null>(null)
    const selectionDisposableRef = useRef<{ dispose: () => void } | null>(null)
    const connectOnceRef = useRef(false)
    const lastSizeRef = useRef<{ cols: number; rows: number } | null>(null)
    const exitNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const [exitInfo, setExitInfo] = useState<{
        code: number | null
        signal: string | null
    } | null>(null)
    const [directKeyPage, setDirectKeyPage] = useState<DirectKeyPage>('control')
    const [moreKeysOpen, setMoreKeysOpen] = useState(false)
    const [pasteDialogOpen, setPasteDialogOpen] = useState(false)
    const [manualPasteText, setManualPasteText] = useState('')
    const [hasSelection, setHasSelection] = useState(false)
    const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)

    const {
        state: terminalState,
        connect,
        write,
        resize,
        disconnect,
        close,
        onReplay,
        onOutput,
        onExit,
    } = useTerminalSocket({
        token,
        sessionId,
        terminalId,
        baseUrl,
    })

    useEffect(() => {
        onReplay((data) => {
            terminalRef.current?.reset()
            terminalRef.current?.write(data)
        })
    }, [onReplay])

    useEffect(() => {
        onOutput((data) => {
            terminalRef.current?.write(data)
        })
    }, [onOutput])

    useEffect(() => {
        onExit((code, signal) => {
            setExitInfo({ code, signal })
            terminalRef.current?.write(`\r\n[process exited${code !== null ? ` with code ${code}` : ''}]`)
            if (exitNavTimerRef.current) {
                clearTimeout(exitNavTimerRef.current)
            }
            exitNavTimerRef.current = setTimeout(() => {
                exitNavTimerRef.current = null
                goBack()
            }, EXIT_NAVIGATION_DELAY_MS)
        })
    }, [onExit, goBack])

    // Raw terminal input AND the quick-key buttons share one sticky-modifier
    // state via the dispatcher, so toggling Ctrl then typing sends the control
    // code. onData is intentionally ungated; the buttons gate via `disabled`.
    const { ctrlActive, altActive, dispatch, toggleModifier, resetModifiers } = useQuickKeyInput({ onSend: write })

    const syncSelectionState = useCallback((terminal: Terminal) => {
        setHasSelection(terminal.hasSelection() && terminal.getSelection().trim().length > 0)
    }, [])

    const handleTerminalMount = useCallback(
        (terminal: Terminal) => {
            terminalRef.current = terminal
            inputDisposableRef.current?.dispose()
            inputDisposableRef.current = terminal.onData((data) => {
                dispatch(data)
            })
            selectionDisposableRef.current?.dispose()
            selectionDisposableRef.current = terminal.onSelectionChange(() => {
                syncSelectionState(terminal)
            })
            syncSelectionState(terminal)
            terminal.focus()
        },
        [dispatch, syncSelectionState]
    )

    const handleResize = useCallback(
        (cols: number, rows: number) => {
            lastSizeRef.current = { cols, rows }
            if (!session || !terminalSupported) {
                return
            }
            if (!connectOnceRef.current) {
                connectOnceRef.current = true
                connect(cols, rows)
            } else {
                resize(cols, rows)
            }
        },
        [session, terminalSupported, connect, resize]
    )

    useEffect(() => {
        if (!session || !terminalSupported) {
            return
        }
        if (connectOnceRef.current) {
            return
        }
        const size = lastSizeRef.current
        if (!size) {
            return
        }
        connectOnceRef.current = true
        connect(size.cols, size.rows)
    }, [session, terminalSupported, connect])

    useEffect(() => {
        connectOnceRef.current = false
        setExitInfo(null)
        setDirectKeyPage('control')
        setMoreKeysOpen(false)
        setHasSelection(false)
        if (exitNavTimerRef.current) {
            clearTimeout(exitNavTimerRef.current)
            exitNavTimerRef.current = null
        }
        disconnect()
    }, [sessionId, disconnect])

    useEffect(() => {
        return () => {
            inputDisposableRef.current?.dispose()
            selectionDisposableRef.current?.dispose()
            connectOnceRef.current = false
            if (exitNavTimerRef.current) {
                clearTimeout(exitNavTimerRef.current)
                exitNavTimerRef.current = null
            }
            disconnect()
        }
    }, [disconnect])

    const handleSendToAgent = useCallback(() => {
        const terminal = terminalRef.current
        if (!terminal) {
            return
        }
        const excerpt = extractTerminalExcerpt(terminal)
        if (!excerpt) {
            return
        }
        appendTerminalExcerptToComposerDraft(sessionId, excerpt)
        void navigate({
            to: '/sessions/$sessionId',
            params: { sessionId },
            ...PRESERVE_SESSION_SIDEBAR_SCROLL,
        })
    }, [navigate, sessionId])

    useEffect(() => {
        if (!terminalSupported) {
            disconnect()
            connectOnceRef.current = false
        }
    }, [session, terminalSupported, disconnect])

    useEffect(() => {
        if (terminalState.status === 'connecting' || terminalState.status === 'connected') {
            setExitInfo(null)
            if (exitNavTimerRef.current) {
                clearTimeout(exitNavTimerRef.current)
                exitNavTimerRef.current = null
            }
        }
    }, [terminalState.status])

    const quickInputDisabled = !session || terminalState.status !== 'connected'
    const writePlainInput = useCallback(
        (text: string) => {
            if (!text || quickInputDisabled) {
                return false
            }
            write(text)
            resetModifiers()
            terminalRef.current?.focus()
            return true
        },
        [quickInputDisabled, write, resetModifiers]
    )

    const handlePasteAction = useCallback(async () => {
        if (quickInputDisabled) {
            return
        }
        const readClipboard = navigator.clipboard?.readText
        if (readClipboard) {
            try {
                const clipboardText = await readClipboard.call(navigator.clipboard)
                if (!clipboardText) {
                    return
                }
                if (writePlainInput(clipboardText)) {
                    return
                }
            } catch {
                // Fall through to manual paste modal.
            }
        }
        setManualPasteText('')
        setPasteDialogOpen(true)
    }, [quickInputDisabled, writePlainInput])

    const handleManualPasteSubmit = useCallback(() => {
        if (!manualPasteText.trim()) {
            return
        }
        if (writePlainInput(manualPasteText)) {
            setPasteDialogOpen(false)
            setManualPasteText('')
        }
    }, [manualPasteText, writePlainInput])

    const handleQuickInput = useCallback(
        (sequence: string) => {
            if (quickInputDisabled) {
                return
            }
            const terminal = terminalRef.current
            // Match xterm's physical cursor keys. Shells/TUIs can enable
            // application cursor mode (DECCKM), which expects SS3, not CSI.
            const cursorSequence = terminal?.modes.applicationCursorKeysMode
                && /^\u001b\[[ABCDHF]$/.test(sequence)
                ? `\u001bO${sequence[2]}`
                : sequence
            dispatch(cursorSequence)
            terminal?.focus()
        },
        [quickInputDisabled, dispatch]
    )

    const handleModifierToggle = useCallback(
        (modifier: 'ctrl' | 'alt') => {
            if (quickInputDisabled) {
                return
            }
            toggleModifier(modifier)
            terminalRef.current?.focus()
        },
        [quickInputDisabled, toggleModifier]
    )

    const handleRetry = useCallback(() => {
        const size = lastSizeRef.current
        if (!size || !session || !terminalSupported) {
            return
        }
        setExitInfo(null)
        connect(size.cols, size.rows, terminalState.status === 'error' && terminalState.inUse)
    }, [session, terminalSupported, connect, terminalState])

    if (!session) {
        return (
            <div className="flex h-full items-center justify-center">
                <LoadingState label="Loading session…" className="text-sm" />
            </div>
        )
    }

    const subtitle = session.metadata?.path ?? sessionId
    const status = terminalState.status
    const errorMessage = !terminalSupported
        ? t('terminal.unsupportedWindows')
        : terminalState.status === 'error'
          ? terminalState.error
          : null

    return (
        <div className="flex h-full min-h-0 flex-col overflow-hidden" data-viewport-scroll-owner="terminal">
            <ConfirmDialog
                isOpen={closeConfirmOpen}
                onClose={() => setCloseConfirmOpen(false)}
                onConfirm={async () => { close(); setCloseConfirmOpen(false); goBack() }}
                isPending={false}
                confirmingLabel={t('terminal.close')}
                destructive
                title={t('terminal.close')}
                description={t('terminal.close.description')}
                confirmLabel={t('terminal.close')}
            />
            <div className="shrink-0 bg-[var(--app-bg)] pt-[var(--route-safe-area-top,env(safe-area-inset-top))]">
                <div className="w-full flex items-center gap-2 p-3 border-b border-[var(--app-border)]">
                    <button
                        type="button"
                        onClick={goBack}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--app-hint)] transition-colors hover:bg-[var(--app-secondary-bg)] hover:text-[var(--app-fg)]"
                    >
                        <BackIcon />
                    </button>
                    <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">Terminal</div>
                        <div className="truncate text-xs text-[var(--app-hint)]">{subtitle}</div>
                    </div>
                    {compactControls ? (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={handleSendToAgent}
                            disabled={!terminalSupported}
                            data-testid="terminal-to-agent"
                            aria-label={
                                hasSelection
                                    ? t('terminal.toAgent.selection')
                                    : t('terminal.toAgent.buffer')
                            }
                            className="max-w-28 shrink-0 px-2 text-xs"
                        >
                            <span className="truncate">
                                {hasSelection
                                    ? t('terminal.toAgent.selection')
                                    : t('terminal.toAgent.buffer')}
                            </span>
                        </Button>
                    ) : null}
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={status !== 'connected'}
                        onClick={() => setCloseConfirmOpen(true)}
                        className="shrink-0 px-2 text-xs"
                    >
                        {t('terminal.close')}
                    </Button>
                    <ConnectionIndicator status={status} />
                </div>
            </div>


            {errorMessage ? (
                <div className="w-full px-3 pt-3">
                    <div className="flex items-center gap-2 rounded-md border border-[var(--app-badge-error-border)] bg-[var(--app-badge-error-bg)] p-3 text-xs text-[var(--app-badge-error-text)]">
                        <span className="min-w-0 flex-1">{errorMessage}</span>
                        {terminalSupported ? (
                            <button
                                type="button"
                                onClick={handleRetry}
                                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-current px-2 font-medium transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                            >
                                <RetryIcon />
                                {t(terminalState.status === 'error' && terminalState.inUse ? 'terminal.takeControl' : 'terminal.retry')}
                            </button>
                        ) : null}
                    </div>
                </div>
            ) : null}

            {exitInfo ? (
                <div className="w-full px-3 pt-3">
                    <div className="rounded-md border border-[var(--app-border)] bg-[var(--app-subtle-bg)] p-3 text-xs text-[var(--app-hint)]">
                        Terminal exited
                        {exitInfo.code !== null ? ` with code ${exitInfo.code}` : ''}
                        {exitInfo.signal ? ` (${exitInfo.signal})` : ''}.
                    </div>
                </div>
            ) : null}

            <div className="flex-1 min-h-0 overflow-hidden bg-[var(--app-bg)]">
                <div className="h-full w-full">
                    {terminalSupported ? (
                        <TerminalView
                            nativeScroll={compactControls}
                            onMount={handleTerminalMount}
                            onResize={handleResize}
                            className="h-full w-full"
                        />
                    ) : (
                        <div className="flex h-full items-center justify-center rounded-md border border-[var(--app-border)] bg-[var(--app-subtle-bg)] p-4 text-sm text-[var(--app-hint)]">
                            {t('terminal.unsupportedWindows')}
                        </div>
                    )}
                </div>
            </div>

            <div className="shrink-0 bg-[var(--app-bg)] border-t border-[var(--app-border)] pb-[var(--app-composer-safe-area-bottom,env(safe-area-inset-bottom))]" data-testid="terminal-controls">
                <div className="w-full px-3">
                    {compactControls ? (
                        <div
                            className="flex flex-col gap-1.5 py-1.5"
                            onMouseDown={(event) => {
                                // Soft keys should not dismiss the software keyboard.
                                if ((event.target as HTMLElement).closest('button')) event.preventDefault()
                            }}
                        >
                            <div
                                className="grid grid-cols-7 gap-1"
                                data-testid="compact-terminal-primary-keys"
                            >
                                {COMPACT_PRIMARY_DIRECT_INPUTS.map(input => (
                                    <QuickKeyButton
                                        key={input.label}
                                        input={input}
                                        disabled={quickInputDisabled}
                                        isActive={input.modifier === 'ctrl' ? ctrlActive : false}
                                        onPress={handleQuickInput}
                                        onToggleModifier={handleModifierToggle}
                                        compact
                                    />
                                ))}
                                <button
                                    type="button"
                                    aria-expanded={moreKeysOpen}
                                    aria-controls="terminal-more-keys"
                                    aria-label={t(moreKeysOpen ? 'terminal.keys.hide' : 'terminal.keys.more')}
                                    title={t(moreKeysOpen ? 'terminal.keys.hide' : 'terminal.keys.more')}
                                    onClick={() => setMoreKeysOpen(open => !open)}
                                    className="h-9 min-w-0 rounded-md border border-[var(--app-border)] bg-[var(--app-secondary-bg)] text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]"
                                >
                                    <span aria-hidden="true">{moreKeysOpen ? '×' : '⋯'}</span>
                                </button>
                            </div>

                            {moreKeysOpen ? (
                                <div id="terminal-more-keys" className="max-h-32 overflow-y-auto overscroll-contain border-t border-[var(--app-border)] pt-1.5">
                                    <div className="sticky top-0 grid grid-cols-4 rounded-md bg-[var(--app-secondary-bg)] p-0.5" role="group" aria-label={t('terminal.direct.pages')}>
                                        {DIRECT_KEY_PAGE_IDS.map(page => (
                                            <button
                                                key={page}
                                                type="button"
                                                onClick={() => setDirectKeyPage(page)}
                                                aria-pressed={directKeyPage === page}
                                                className={`h-8 min-w-0 rounded-md px-1 text-[11px] font-medium ${directKeyPage === page ? 'bg-[var(--app-bg)] text-[var(--app-fg)]' : 'text-[var(--app-hint)]'}`}
                                            >
                                                {t(`terminal.direct.page.${page}`)}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="mt-1.5 grid grid-cols-4 gap-1.5 pb-0.5" data-testid="compact-terminal-quick-keys">
                                        {directKeyPage === 'control' ? (
                                            <button
                                                type="button"
                                                onClick={() => { void handlePasteAction() }}
                                                disabled={quickInputDisabled}
                                                className="h-9 rounded-md border border-[var(--app-border)] bg-[var(--app-secondary-bg)] px-1.5 text-xs font-medium disabled:opacity-50"
                                            >
                                                {t('button.paste')}
                                            </button>
                                        ) : null}
                                        {COMPACT_DIRECT_INPUTS[directKeyPage]
                                            .filter(input => !COMPACT_PRIMARY_DIRECT_INPUTS.some(primary => primary.label === input.label))
                                            .map(input => (
                                                <QuickKeyButton
                                                    key={input.label}
                                                    input={input}
                                                    disabled={quickInputDisabled}
                                                    isActive={input.modifier === 'alt' ? altActive : false}
                                                    onPress={handleQuickInput}
                                                    onToggleModifier={handleModifierToggle}
                                                    compact
                                                />
                                            ))}
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2 py-2">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        void handlePasteAction()
                                    }}
                                    disabled={quickInputDisabled}
                                    className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-secondary-bg)] px-3 py-2 text-sm font-medium text-[var(--app-fg)] transition-colors hover:bg-[var(--app-subtle-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-button)] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {t('button.paste')}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSendToAgent}
                                    disabled={!terminalSupported}
                                    data-testid="terminal-to-agent"
                                    aria-label={
                                        hasSelection
                                            ? t('terminal.toAgent.selection')
                                            : t('terminal.toAgent.buffer')
                                    }
                                    className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-secondary-bg)] px-3 py-2 text-sm font-medium text-[var(--app-fg)] transition-colors hover:bg-[var(--app-subtle-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-button)] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {hasSelection
                                        ? t('terminal.toAgent.selection')
                                        : t('terminal.toAgent.buffer')}
                                </button>
                            </div>
                            <QuickKeyRows
                                ctrlActive={ctrlActive}
                                altActive={altActive}
                                disabled={quickInputDisabled}
                                onPress={handleQuickInput}
                                onToggleModifier={handleModifierToggle}
                            />
                        </div>
                    )}
                </div>
            </div>

            <Dialog
                open={pasteDialogOpen}
                onOpenChange={(open) => {
                    setPasteDialogOpen(open)
                    if (!open) {
                        setManualPasteText('')
                    }
                }}
            >
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t('terminal.paste.fallbackTitle')}</DialogTitle>
                        <DialogDescription>
                            {t('terminal.paste.fallbackDescription')}
                        </DialogDescription>
                    </DialogHeader>
                    <textarea
                        value={manualPasteText}
                        onChange={(event) => setManualPasteText(event.target.value)}
                        placeholder={t('terminal.paste.placeholder')}
                        className="mt-2 min-h-32 w-full resize-y rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] p-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--app-link)]"
                        autoCapitalize="none"
                        autoCorrect="off"
                    />
                    <div className="mt-3 flex justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                                setPasteDialogOpen(false)
                                setManualPasteText('')
                            }}
                        >
                            {t('button.cancel')}
                        </Button>
                        <Button
                            type="button"
                            onClick={handleManualPasteSubmit}
                            disabled={!manualPasteText.trim()}
                        >
                            {t('button.paste')}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}

import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { CanvasAddon } from '@xterm/addon-canvas'
import '@xterm/xterm/css/xterm.css'
import { ensureBuiltinFontLoaded, getFontProvider } from '@/lib/terminalFont'
import { getInitialTerminalFontSize } from '@/hooks/useTerminalFontSize'
import { attachNativeTerminalScroll } from './nativeScroll'
import { fitTerminal } from './fitTerminal'
import './terminal.css'

function resolveThemeColors(): { background: string; foreground: string; selectionBackground: string } {
    const styles = getComputedStyle(document.documentElement)
    const background = styles.getPropertyValue('--app-bg').trim() || '#000000'
    const foreground = styles.getPropertyValue('--app-fg').trim() || '#ffffff'
    const selectionBackground = styles.getPropertyValue('--app-subtle-bg').trim() || 'rgba(255, 255, 255, 0.2)'
    return { background, foreground, selectionBackground }
}

export function TerminalView(props: {
    onMount?: (terminal: Terminal) => void
    onResize?: (cols: number, rows: number) => void
    className?: string
    nativeScroll?: boolean
}) {
    const viewportRef = useRef<HTMLDivElement | null>(null)
    const trackRef = useRef<HTMLDivElement | null>(null)
    const nativeScrollRef = useRef(props.nativeScroll)
    const nativeScrollCleanupRef = useRef<(() => void) | null>(null)
    const containerRef = useRef<HTMLDivElement | null>(null)
    const terminalRef = useRef<Terminal | null>(null)
    const onMountRef = useRef(props.onMount)
    const onResizeRef = useRef(props.onResize)

    useEffect(() => {
        onMountRef.current = props.onMount
    }, [props.onMount])

    useEffect(() => {
        onResizeRef.current = props.onResize
    }, [props.onResize])

    useEffect(() => {
        nativeScrollRef.current = props.nativeScroll
        nativeScrollCleanupRef.current?.()
        nativeScrollCleanupRef.current = null
        if (props.nativeScroll && terminalRef.current && viewportRef.current && trackRef.current && containerRef.current) {
            nativeScrollCleanupRef.current = attachNativeTerminalScroll(
                terminalRef.current, viewportRef.current, trackRef.current, containerRef.current,
            )
        }
    }, [props.nativeScroll])

    useEffect(() => {
        const container = containerRef.current
        if (!container) return

        const abortController = new AbortController()

        const fontProvider = getFontProvider()
        const fontSize = getInitialTerminalFontSize()
        const { background, foreground, selectionBackground } = resolveThemeColors()
        const terminal = new Terminal({
            cursorBlink: true,
            fontFamily: fontProvider.getFontFamily(),
            fontSize,
            theme: {
                background,
                foreground,
                cursor: foreground,
                selectionBackground
            },
            convertEol: true,
            customGlyphs: true
        })

        const fitAddon = new FitAddon()
        const webLinksAddon = new WebLinksAddon()
        const canvasAddon = new CanvasAddon()
        terminal.loadAddon(fitAddon)
        terminal.loadAddon(webLinksAddon)
        terminal.loadAddon(canvasAddon)
        terminal.open(container)
        terminalRef.current = terminal
        if (nativeScrollRef.current && viewportRef.current && trackRef.current) {
            nativeScrollCleanupRef.current = attachNativeTerminalScroll(
                terminal, viewportRef.current, trackRef.current, container,
            )
        }

        const fit = () => {
            if (abortController.signal.aborted) return
            fitTerminal(terminal, fitAddon, container, Boolean(nativeScrollRef.current))
            onResizeRef.current?.(terminal.cols, terminal.rows)
        }
        const observer = new ResizeObserver(() => {
            requestAnimationFrame(() => {
                fit()
            })
        })
        observer.observe(container)

        const refreshFont = (forceRemeasure = false) => {
            if (abortController.signal.aborted) return
            const nextFamily = fontProvider.getFontFamily()

            if (forceRemeasure && terminal.options.fontFamily === nextFamily) {
                terminal.options.fontFamily = `${nextFamily}, "__hapi_font_refresh__"`
                requestAnimationFrame(() => {
                    if (abortController.signal.aborted) return
                    terminal.options.fontFamily = nextFamily
                    if (terminal.rows > 0) {
                        terminal.refresh(0, terminal.rows - 1)
                    }
                    fit()
                })
                return
            }

            terminal.options.fontFamily = nextFamily
            if (terminal.rows > 0) {
                terminal.refresh(0, terminal.rows - 1)
            }
            fit()
        }

        void ensureBuiltinFontLoaded().then(loaded => {
            if (!loaded) return
            refreshFont(true)
        })

        // Cleanup on abort
        abortController.signal.addEventListener('abort', () => {
            nativeScrollCleanupRef.current?.()
            nativeScrollCleanupRef.current = null
            observer.disconnect()
            fitAddon.dispose()
            webLinksAddon.dispose()
            canvasAddon.dispose()
            terminal.dispose()
            terminalRef.current = null
        })

        requestAnimationFrame(() => {
            fit()
        })
        onMountRef.current?.(terminal)

        return () => abortController.abort()
    }, [])

    return (
        <div
            ref={viewportRef}
            className={`h-full w-full ${props.nativeScroll ? 'terminal-native-scroll' : ''} ${props.className ?? ''}`}
        >
            <div ref={trackRef} className="h-full w-full">
                <div ref={containerRef} className={`h-full w-full ${props.nativeScroll ? 'terminal-native-screen' : ''}`} />
            </div>
        </div>
    )
}

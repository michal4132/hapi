import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'

// FitAddon itself reads these renderer metrics: xterm has no public cell-size
// API or fit option to omit its scrollbar gutter. Keep the internal access here
// and fall back to the standard addon if xterm changes its renderer contract.
type TerminalWithRenderer = Terminal & {
    _core?: { _renderService?: { dimensions: { css: { cell: { width: number; height: number } } } } }
}

export function fitTerminal(terminal: Terminal, addon: FitAddon, container: HTMLElement, nativeScroll: boolean): void {
    if (!nativeScroll) {
        addon.fit()
        return
    }
    const cell = (terminal as TerminalWithRenderer)._core?._renderService?.dimensions.css.cell
    if (!cell || !Number.isFinite(cell.width) || !Number.isFinite(cell.height) || cell.width <= 0 || cell.height <= 0) {
        addon.fit()
        return
    }
    if (container.clientWidth <= 0 || container.clientHeight <= 0) return
    // The native viewport hides xterm's own scrollbar. Use its entire content
    // box without changing scrollback (setting scrollback=0 would erase history).
    const cols = Math.max(2, Math.floor(container.clientWidth / cell.width))
    const rows = Math.max(1, Math.floor(container.clientHeight / cell.height))
    if (terminal.cols !== cols || terminal.rows !== rows) terminal.resize(cols, rows)
}

import { describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import { fitTerminal } from './fitTerminal'

function fixture(width = 402, cellWidth = 8) {
    const resize = vi.fn()
    const fit = vi.fn()
    const terminal = {
        cols: 48, rows: 20, resize,
        options: { scrollback: 1000 },
        _core: { _renderService: { dimensions: { css: { cell: { width: cellWidth, height: 21 } } } } },
    }
    const container = { clientWidth: width, clientHeight: 329 } as HTMLElement
    const run = (native = true) => fitTerminal(terminal as unknown as Terminal, { fit } as unknown as FitAddon, container, native)
    return { terminal, resize, fit, run }
}

describe('terminal fit without a mobile scrollbar gutter', () => {
    it('uses the full width for columns without discarding scrollback', () => {
        const { terminal, run, resize, fit } = fixture()
        run()
        expect(resize).toHaveBeenCalledWith(50, 15)
        expect(terminal.options.scrollback).toBe(1000)
        expect(fit).not.toHaveBeenCalled()
    })

    it('keeps fractional font metrics from overflowing the viewport', () => {
        const { run, resize } = fixture(402, 7.5)
        run()
        expect(resize).toHaveBeenCalledWith(53, 15)
    })

    it('retains standard desktop fitting', () => {
        const { run, resize, fit } = fixture()
        run(false)
        expect(fit).toHaveBeenCalledOnce()
        expect(resize).not.toHaveBeenCalled()
    })

    it('uses the standard addon before renderer metrics become available', () => {
        const { run, resize, fit } = fixture(402, 0)
        run()
        expect(fit).toHaveBeenCalledOnce()
        expect(resize).not.toHaveBeenCalled()
    })

    it('does not resize a hidden terminal or repeat an unchanged size', () => {
        const hidden = fixture(0)
        hidden.run()
        expect(hidden.resize).not.toHaveBeenCalled()
        const same = fixture()
        same.terminal.cols = 50
        same.terminal.rows = 15
        same.run()
        expect(same.resize).not.toHaveBeenCalled()
    })
})

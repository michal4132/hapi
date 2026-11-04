import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandOutputPreview, ToolProgressBatcher } from './toolProgress';

afterEach(() => { vi.useRealTimers(); });

describe('ToolProgressBatcher', () => {
    it('publishes the latest snapshot without postponing the window during continuous output', () => {
        vi.useFakeTimers();
        const batcher = new ToolProgressBatcher();
        const publish = vi.fn();
        for (let snapshot = 1; snapshot <= 5; snapshot++) {
            batcher.queue('command', () => publish(snapshot));
            vi.advanceTimersByTime(50);
        }
        expect(publish.mock.calls).toEqual([[5]]);
        batcher.queue('command', () => publish(6));
        vi.advanceTimersByTime(249);
        expect(publish).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(publish.mock.calls).toEqual([[5], [6]]);
    });

    it('flushes final output immediately and prevents a pending snapshot from following it', () => {
        vi.useFakeTimers();
        const batcher = new ToolProgressBatcher();
        const publish = vi.fn();
        batcher.queue('command', () => publish('running'));
        batcher.flush('command', () => publish('finished'));
        expect(publish.mock.calls).toEqual([['finished']]);
        vi.advanceTimersByTime(1000);
        expect(publish).toHaveBeenCalledTimes(1);
        batcher.flush('empty-command', () => publish('finished without output'));
        expect(publish.mock.calls).toEqual([['finished'], ['finished without output']]);
    });

    it('isolates command cancellation and clears all updates on reset', () => {
        vi.useFakeTimers();
        const batcher = new ToolProgressBatcher();
        const publish = vi.fn();
        batcher.queue('first', () => publish('first'));
        batcher.queue('second', () => publish('second'));
        batcher.cancel('first');
        vi.advanceTimersByTime(250);
        expect(publish.mock.calls).toEqual([['second']]);
        batcher.queue('first', () => publish('late first'));
        batcher.queue('second', () => publish('late second'));
        batcher.clear();
        vi.advanceTimersByTime(1000);
        expect(publish).toHaveBeenCalledTimes(1);
    });

    it('allows a publisher to schedule its next update', () => {
        vi.useFakeTimers();
        const batcher = new ToolProgressBatcher();
        const next = vi.fn();
        batcher.queue('command', () => batcher.queue('command', next));
        vi.advanceTimersByTime(250);
        expect(next).not.toHaveBeenCalled();
        vi.advanceTimersByTime(250);
        expect(next).toHaveBeenCalledTimes(1);
    });
});

describe('commandOutputPreview', () => {
    it('preserves whitespace and output at the limit', () => {
        expect(commandOutputPreview('  tick\n\n')).toBe('  tick\n\n');
        const output = '🙂' + 'x'.repeat(127_998);
        expect(commandOutputPreview(output)).toBe(output);
    });

    it('retains the latest output and marks omitted content', () => {
        const output = 'old\n' + 'x'.repeat(128_000) + '\n  latest\n';
        expect(commandOutputPreview(output)).toBe('… earlier output omitted from live preview …\n' + output.slice(-128_000));
    });

    it('keeps Unicode intact when truncation falls inside a surrogate pair', () => {
        const tail = 'x'.repeat(127_999);
        expect(commandOutputPreview('a🙂' + tail)).toBe('… earlier output omitted from live preview …\n' + tail);
    });
});

import { describe, expect, it, vi } from 'vitest';
import type { ApiSessionClient } from '@/api/apiSession';
import { SharedCodexProjection } from './projection';

function setup(parentThreadId?: string) {
    const send = vi.fn();
    const session = { getMetadata: () => ({}), sendAgentMessage: send } as unknown as ApiSessionClient;
    const projection = new SharedCodexProjection(session, 'thread', async () => {}, parentThreadId);
    const notify = (method: string, data: Record<string, unknown>) => projection.notification(method, { threadId: 'thread', turnId: 'turn', ...data });
    const bodies = () => send.mock.calls.map(([body]) => parentThreadId ? body.message : body);
    return { send, projection, notify, bodies };
}

describe('live Codex command output projection', () => {
    it.each([undefined, 'parent'])('streams snapshots on the same running card, then settles once (parent: %s)', async parent => {
        vi.useFakeTimers();
        const { projection, notify, bodies, send } = setup(parent);
        try {
            await notify('item/started', { item: { id: 'cmd', type: 'commandExecution', command: 'run tests', cwd: '/repo' } });
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'one\n' });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().at(-1)).toMatchObject({ type: 'tool-call', name: 'CodexBash', callId: 'cmd',
                input: { command: 'run tests', cwd: '/repo' }, progress: { stdout: 'one\n' }, turn_id: 'turn' });
            expect(bodies().some(body => body.type === 'tool-call-result')).toBe(false);
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'one\n' });
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'two\n' });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().filter(body => body.progress)).toHaveLength(2);
            expect(bodies().at(-1).progress.stdout).toBe('one\none\ntwo\n');
            expect(new Set(send.mock.calls.map(([, id]) => id)).size).toBe(send.mock.calls.length);
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'pending\n' });
            await notify('item/completed', { item: { id: 'cmd', type: 'commandExecution', aggregatedOutput: 'final output', exitCode: 1 } });
            await vi.advanceTimersByTimeAsync(1000);
            expect(bodies()).toHaveLength(4);
            expect(bodies().at(-1)).toMatchObject({ type: 'tool-call-result', callId: 'cmd', output: { stdout: 'final output' }, is_error: true });
        } finally { projection.reset(); vi.useRealTimers(); }
    });

    it('keeps concurrent command output separate and cancels queued snapshots on reset', async () => {
        vi.useFakeTimers();
        const { projection, notify, bodies, send } = setup();
        try {
            for (const id of ['first', 'second']) await notify('item/started', { item: { id, type: 'commandExecution', command: id } });
            await notify('item/commandExecution/outputDelta', { itemId: 'first', delta: 'A' });
            await notify('item/commandExecution/outputDelta', { itemId: 'second', delta: 'B' });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().filter(body => body.progress).map(body => [body.callId, body.progress.stdout])).toEqual([['first', 'A'], ['second', 'B']]);
            await notify('item/commandExecution/outputDelta', { itemId: 'first', delta: 'discard' });
            projection.reset(); send.mockClear();
            await vi.advanceTimersByTimeAsync(250);
            expect(send).not.toHaveBeenCalled();
        } finally { projection.reset(); vi.useRealTimers(); }
    });

    it('restores active snapshots without marking the command finished', async () => {
        vi.useFakeTimers();
        const { projection, notify, bodies } = setup();
        try {
            await projection.history({ turns: [{ id: 'turn', status: 'inProgress', items: [
                { id: 'cmd', type: 'commandExecution', command: 'run', aggregatedOutput: 'before\n', status: 'inProgress' }
            ] }] });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().at(-1)).toMatchObject({ type: 'tool-call', progress: { stdout: 'before\n' } });
            expect(bodies().some(body => body.type === 'tool-call-result')).toBe(false);
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'after\n' });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().at(-1).progress.stdout).toBe('before\nafter\n');
        } finally { projection.reset(); vi.useRealTimers(); }
    });

    it('restores reconnect history after live output has already arrived', async () => {
        vi.useFakeTimers();
        const { projection, notify, bodies } = setup();
        try {
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'during\n' });
            await projection.history({ turns: [{ id: 'turn', status: 'inProgress', items: [
                { id: 'cmd', type: 'commandExecution', command: 'run', aggregatedOutput: 'before\nduring\n', status: 'inProgress' }
            ] }] });
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: 'after\n' });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().at(-1)).toMatchObject({ callId: 'cmd', progress: { stdout: 'before\nduring\nafter\n' } });
            expect(bodies().some(body => body.type === 'tool-call-result')).toBe(false);
        } finally { projection.reset(); vi.useRealTimers(); }
    });

    it('bounds live previews without truncating the final result', async () => {
        vi.useFakeTimers();
        const { projection, notify, bodies } = setup();
        const output = 'start\n' + 'x'.repeat(140_000) + '\nlatest';
        try {
            await notify('item/started', { item: { id: 'cmd', type: 'commandExecution', command: 'run' } });
            await notify('item/commandExecution/outputDelta', { itemId: 'cmd', delta: output });
            await vi.advanceTimersByTimeAsync(250);
            expect(bodies().at(-1).progress.stdout).toBe('… earlier output omitted from live preview …\n' + output.slice(-128_000));
            await notify('item/completed', { item: { id: 'cmd', type: 'commandExecution', aggregatedOutput: output, exitCode: 0 } });
            expect(bodies().at(-1)).toMatchObject({ type: 'tool-call-result', output: { stdout: output }, is_error: false });
        } finally { projection.reset(); vi.useRealTimers(); }
    });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SharedCodexQueue } from './queue';

const input = [{ type: 'text', text: 'hello' }];
const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function fixture() {
    const dir = await mkdtemp(join(tmpdir(), 'hapi-queue-')); directories.push(dir);
    const rpc = vi.fn<(method: string, params: unknown) => Promise<unknown>>();
    const client = { request: async <T>(method: string, params?: unknown) => await rpc(method, params) as T };
    const consumed = vi.fn(); const uncertain = vi.fn();
    const queue = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain);
    await queue.load();
    return { queue, rpc, consumed, uncertain, client, dir };
}
describe('shared native queue', () => {
    it('coalesces queue changes but reads again when another change arrives during the snapshot', async () => {
        const { queue, rpc } = await fixture();
        let release!: (page: unknown) => void;
        rpc.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
            .mockResolvedValueOnce({ data: [{ id: 'n', input, clientUserMessageId: 'later' }] });
        const first = queue.reconcile();
        await vi.waitFor(() => expect(rpc).toHaveBeenCalledOnce());
        const next = queue.reconcile(); const last = queue.reconcile();
        release({ data: [] });
        await Promise.all([first, next, last]);
        expect(queue.state('later')).toBe('queued'); expect(rpc).toHaveBeenCalledTimes(2);
    });
    it('retries failed ledger persistence before publishing a consumption receipt', async () => {
        const { client, dir, consumed, uncertain } = await fixture();
        const file = join(dir, 'blocked.json');
        await mkdir(file);
        const queue = new SharedCodexQueue(client, 'thread', file, consumed, uncertain);
        await expect(queue.committed('accepted')).rejects.toThrow();
        await queue.publishReceipts();
        expect(consumed).not.toHaveBeenCalled(); expect(queue.needsRecovery()).toBe(true);
        await rm(file, { recursive: true });
        await queue.committedMany([]);
        expect(JSON.parse(await readFile(file, 'utf8')).entries.accepted.state).toBe('consumed');
        expect(consumed).toHaveBeenCalledWith(['accepted'], undefined);
    });
    it('does not let missing old hub rows starve newer receipts', async () => {
        const { client, dir, uncertain } = await fixture();
        const ack = vi.fn(async (_ids: string[]): Promise<string[]> => []);
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'fair.json'), ack, uncertain);
        await queue.committedMany(Array.from({ length: 101 }, (_, i) => `old-${i}`));
        await queue.publishReceipts();
        await queue.committed('new'); await queue.publishReceipts();
        await queue.publishReceipts();
        expect(ack.mock.calls.some(([ids]) => ids.includes('new'))).toBe(true);
        expect(ack.mock.calls.every(([ids]) => ids.length <= 100)).toBe(true);
    });
    it('retries partial and lost hub receipts without repeating native submission', async () => {
        const { client, dir, rpc, uncertain } = await fixture();
        const ack = vi.fn<(ids: string[]) => Promise<string[]>>(async ids => ids.filter(id => id === 'first'));
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'receipts.json'), ack, uncertain);
        await queue.committedMany(['first', 'second']); await queue.publishReceipts();
        ack.mockRejectedValueOnce(new Error('ACK lost'));
        await queue.publishReceipts();
        expect(ack).toHaveBeenLastCalledWith(['second'], undefined);
        ack.mockImplementation(async ids => ids);
        await queue.publishReceipts();
        ack.mockClear(); await queue.publishReceipts();
        expect(ack).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'receipts.json'), ack, uncertain);
        await restarted.load(); await restarted.replay();
        expect(ack).toHaveBeenCalledWith(['first', 'second'], undefined);
    });
    it('persists consumption and permits native cancellation while a hub ACK is delayed', async () => {
        const { client, dir, rpc, uncertain } = await fixture();
        let release!: (ids: string[]) => void;
        const ack = vi.fn(() => new Promise<string[]>(resolve => { release = resolve; }));
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'slow-hub.json'), ack, uncertain);
        await queue.committed('received');
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'native', input, clientUserMessageId: 'cancel' } });
        await queue.enqueue('cancel', input);
        rpc.mockResolvedValueOnce({ deleted: true });
        expect(await queue.cancel('cancel')).toBe(true);
        expect(rpc.mock.calls.map(([method]) => method)).toEqual(['thread/queue/add', 'thread/queue/delete']);
        release(['received']); await queue.publishReceipts();
    });
    it('cancels native input missing from the local ledger without guessing from absence', async () => {
        const { queue, rpc } = await fixture();
        rpc.mockResolvedValueOnce({ data: [{ id: 'native', input, clientUserMessageId: 'local' }] })
            .mockResolvedValueOnce({ deleted: true });
        expect(await queue.cancel('local')).toBe(true);
        expect(rpc).toHaveBeenLastCalledWith('thread/queue/delete', { threadId: 'thread', queuedSubmissionId: 'native' });
        rpc.mockResolvedValueOnce({ data: [] });
        expect(await queue.cancel('unknown')).toBe('indeterminate');
        expect(rpc.mock.calls.filter(([method]) => method === 'thread/queue/delete')).toHaveLength(1);
    });
    it('replays proven consumption after restart without needing uncompacted native history', async () => {
        const { queue, client, dir, consumed, uncertain, rpc } = await fixture();
        await queue.committed('accepted');
        consumed.mockClear();
        const restored = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain);
        await restored.load(); await restored.replay();
        expect(consumed).toHaveBeenCalledWith(['accepted'], undefined);
        expect(uncertain).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
    });
    it('repairs unknown delivery when the unchanged input is confirmed in the native queue', async () => {
        const { client, dir, consumed, uncertain, rpc } = await fixture();
        const requeued = vi.fn(async () => true);
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'reconcile.json'), consumed, uncertain, undefined, requeued);
        const submission = { id: 'native', input, clientUserMessageId: 'local' };
        rpc.mockResolvedValueOnce({ queuedSubmission: submission }); await queue.enqueue('local', input);
        rpc.mockResolvedValueOnce({ data: [] }); await queue.reconcile();
        expect(queue.state('local')).toBe('unknown');
        rpc.mockResolvedValueOnce({ data: [submission] }); await queue.reconcile();
        expect(queue.state('local')).toBe('queued'); expect(requeued).toHaveBeenCalledWith(['local']);
        expect(consumed).not.toHaveBeenCalled();
        expect(rpc.mock.calls.filter(([method]) => method === 'thread/queue/add')).toHaveLength(1);
        requeued.mockClear(); await queue.replay();
        expect(requeued).toHaveBeenCalledWith(['local']);
    });
    it('publishes confirmed cancellation even if the caller has stopped waiting for its ACK', async () => {
        const { client, dir, consumed, uncertain, rpc } = await fixture();
        const mirror = vi.fn();
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'cancel.json'), consumed, uncertain, mirror);
        const submission = { id: 'native', input, clientUserMessageId: 'local' };
        rpc.mockResolvedValueOnce({ queuedSubmission: submission }); await queue.enqueue('local', input);
        rpc.mockResolvedValueOnce({ deleted: true });
        expect(await queue.cancel('local')).toBe(true);
        expect(mirror).toHaveBeenCalledWith('local', null);
        expect(queue.state('local')).toBe('canceled'); expect(consumed).not.toHaveBeenCalled();
    });
    it('does not restore potentially stale input when the shutdown snapshot is unavailable', async () => {
        const { queue, rpc, uncertain } = await fixture();
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'n', input, clientUserMessageId: 'local' } }); await queue.enqueue('local', input);
        rpc.mockRejectedValueOnce(new Error('snapshot lost')); await queue.suspend();
        expect(queue.state('local')).toBe('unknown'); expect(uncertain).toHaveBeenCalledWith(['local']);
        expect(rpc.mock.calls.some(([method]) => method === 'thread/queue/delete')).toBe(false);
    });
    it('returns only confirmed-deleted input to ordinary cold-resume delivery, preserving native edits', async () => {
        const { queue, rpc, client, dir, consumed, uncertain } = await fixture();
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'n', input, clientUserMessageId: 'local' } });
        await queue.enqueue('local', input);
        const edited = [{ type: 'text', text: 'edited in native queue' }];
        rpc.mockResolvedValueOnce({ data: [{ id: 'n', input: edited, clientUserMessageId: 'local' }] })
            .mockResolvedValueOnce({ deleted: true });
        await queue.suspend();
        expect(queue.state('local')).toBe('released'); expect(consumed).not.toHaveBeenCalled();
        const requeued = vi.fn(async () => true);
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain, undefined, requeued);
        await restarted.load(); rpc.mockResolvedValueOnce({ data: [] }); await restarted.reconcile();
        expect(requeued).toHaveBeenCalledWith(['local']);
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'new-n', input: edited, clientUserMessageId: 'local' } });
        await restarted.enqueue('local', input);
        expect(rpc).toHaveBeenLastCalledWith('thread/queue/add', { threadId: 'thread', input: edited, clientUserMessageId: 'local' });
        await restarted.committed('local'); await restarted.enqueue('local', input);
        expect(rpc.mock.calls.filter(([method]) => method === 'thread/queue/add')).toHaveLength(2);
    });
    it.each(['consumed', 'missing', 'lost ACK'] as const)('does not replay a suspended submission whose delete outcome is %s', async outcome => {
        const { queue, rpc, client, dir, consumed, uncertain } = await fixture();
        const queued = { id: 'n', input, clientUserMessageId: 'local' };
        rpc.mockResolvedValueOnce({ queuedSubmission: queued }); await queue.enqueue('local', input);
        rpc.mockResolvedValueOnce({ data: [queued] }).mockImplementationOnce(async () => {
            if (outcome === 'lost ACK') throw new Error('connection lost');
            if (outcome === 'consumed') await queue.committed('local');
            return { deleted: false };
        });
        await queue.suspend(); expect(queue.state('local')).toBe(outcome === 'consumed' ? 'consumed' : 'unknown');
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain);
        await restarted.load(); rpc.mockResolvedValue({ data: [] }); await restarted.enqueue('local', input);
        expect(rpc.mock.calls.filter(([method]) => method === 'thread/queue/add')).toHaveLength(1);
    });
    it('never repeats a completed or uncertain slash-command mutation after execution replacement', async () => {
        const { queue, client, dir, consumed, uncertain } = await fixture();
        const create = vi.fn(async () => null);
        await queue.command('clear', create);
        await expect(queue.command('unknown', async () => { throw new Error('lost binding ACK'); })).rejects.toThrow();
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain); await restarted.load();
        await restarted.command('clear', create);
        await expect(restarted.command('unknown', create)).rejects.toThrow('not replaying');
        expect(create).toHaveBeenCalledOnce(); expect(consumed).toHaveBeenCalledWith(['clear'], undefined);
    });
    it('remembers cold-history acceptance before redelivery from the hub', async () => {
        const { queue, rpc, client, dir, consumed, uncertain } = await fixture();
        await queue.committed('history-only');
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain); await restarted.load();
        await restarted.enqueue('history-only', input);
        expect(rpc).not.toHaveBeenCalled(); expect(consumed).toHaveBeenCalledWith(['history-only'], undefined);
    });
    it('adopts native queued input, mirrors edits and withdraws only after a proven native delete', async () => {
        const { rpc, client, dir, consumed, uncertain } = await fixture(); const mirror = vi.fn();
        const queue = new SharedCodexQueue(client, 'thread', join(dir, 'native.json'), consumed, uncertain, mirror); await queue.load();
        rpc.mockResolvedValue({ data: [{ id: 'n', clientUserMessageId: 'native', input }], nextCursor: null });
        await queue.reconcile(); expect(mirror).toHaveBeenCalledWith('native', input);
        rpc.mockResolvedValue({ data: [], nextCursor: null }); await queue.reconcile();
        expect(queue.state('native')).toBe('unknown'); expect(mirror).not.toHaveBeenCalledWith('native', null);
        await queue.deleted('n'); expect(mirror).toHaveBeenCalledWith('native', null);
    });
    it('treats a failed reconciliation during cancel as indeterminate, not a failed ACK', async () => {
        const { queue, rpc } = await fixture();
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'n', input, clientUserMessageId: 'local' } }); await queue.enqueue('local', input);
        rpc.mockRejectedValue(new Error('disconnected'));
        expect(await queue.cancel('local')).toBe('indeterminate');
    });
    it('uses queue/add only, with no enqueue-time model/settings or second drainer', async () => {
        const { queue, rpc } = await fixture();
        rpc.mockResolvedValue({ queuedSubmission: { id: 'native', input, clientUserMessageId: 'local' } });
        await queue.enqueue('local', input);
        expect(rpc.mock.calls).toEqual([['thread/queue/add', { threadId: 'thread', input, clientUserMessageId: 'local' }]]);
    });
    it('does not downgrade a committed event arriving before the queue ACK', async () => {
        const { queue, rpc, consumed } = await fixture();
        rpc.mockImplementation(async () => { await queue.committed('local'); return { queuedSubmission: { id: 'native', input, clientUserMessageId: 'local' } }; });
        await queue.enqueue('local', input);
        expect(queue.state('local')).toBe('consumed'); expect(consumed).toHaveBeenCalledWith(['local'], undefined);
    });
    it('persists uncertainty before dispatch and never blindly re-enqueues after a crash', async () => {
        const { queue, rpc, client, dir, consumed, uncertain } = await fixture();
        rpc.mockResolvedValueOnce({ invalidResponse: true });
        await expect(queue.enqueue('local', input)).rejects.toThrow();
        const restarted = new SharedCodexQueue(client, 'thread', join(dir, 'ledger.json'), consumed, uncertain); await restarted.load();
        rpc.mockResolvedValue({ data: [], nextCursor: null });
        await restarted.enqueue('local', input);
        expect(restarted.state('local')).toBe('unknown');
        expect(rpc.mock.calls.filter(([method]) => method === 'thread/queue/add')).toHaveLength(1);
    });
    it('waits for a definitive native delete before acknowledging cancellation', async () => {
        const { queue, rpc } = await fixture();
        rpc.mockResolvedValueOnce({ queuedSubmission: { id: 'native', input, clientUserMessageId: 'local' } }); await queue.enqueue('local', input);
        rpc.mockResolvedValueOnce({ deleted: false });
        expect(await queue.cancel('local')).toBe('indeterminate');
    });
    it('pins steer to one turn and restores only on explicit rejection', async () => {
        const { queue, rpc } = await fixture();
        const queued = { id: 'native', input, clientUserMessageId: 'local' };
        rpc.mockResolvedValueOnce({ queuedSubmission: queued }); await queue.enqueue('local', input);
        rpc.mockResolvedValueOnce({ data: [queued], nextCursor: null }).mockResolvedValueOnce({ deleted: true })
            .mockRejectedValueOnce(new Error('expected active turn id mismatch')).mockResolvedValueOnce({ queuedSubmission: { ...queued, id: 'restored' } });
        expect(await queue.steer('local', 'turn-a')).toMatchObject({ steered: false });
        expect(rpc.mock.calls[3]).toEqual(['turn/steer', { threadId: 'thread', expectedTurnId: 'turn-a', input, clientUserMessageId: 'local' }]);
        expect(queue.state('local')).toBe('queued');
    });
});

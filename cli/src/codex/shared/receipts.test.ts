import { afterEach, describe, expect, it } from 'vitest';
import { appendFile, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CodexDeliveryReceipts } from './receipts';

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
const meta = (id = 'thread') => ({ type: 'session_meta', payload: { id } });
const receipt = (id: string, thread = 'thread') => ({ type: 'event_msg', payload: {
    type: 'item_completed', thread_id: thread, turn_id: 'turn',
    item: { type: 'UserMessage', id: `native-${id}`, client_id: id, content: [] }
} });
const lines = (...events: unknown[]) => events.map(event => JSON.stringify(event) + '\n').join('');
async function fixture() {
    const dir = await mkdtemp(join(tmpdir(), 'hapi-receipts-')); directories.push(dir);
    const path = join(dir, 'rollout.jsonl'); const source = { id: 'thread', path };
    return { path, source, reader: new CodexDeliveryReceipts('thread') };
}

describe('native delivery receipt recovery', () => {
    it('recovers exact IDs across compaction and reads only newly appended complete records', async () => {
        const { path, source, reader } = await fixture();
        await writeFile(path, lines(meta(), receipt('before'), { type: 'compacted', payload: { message: 'summary' } }));
        expect(await reader.read(source)).toEqual(['before']);
        expect(await reader.read(source)).toEqual([]);
        const next = lines(receipt('after'));
        await appendFile(path, next.slice(0, -2));
        expect(await reader.read(source)).toEqual([]);
        await appendFile(path, next.slice(-2));
        expect(await reader.read(source)).toEqual(['after']);
    });
    it('rejects another thread, embedded text, incomplete events, and conflicting identity', async () => {
        const { path, source, reader } = await fixture();
        await writeFile(path, lines(meta(), receipt('other', 'child'),
            { type: 'response_item', payload: { role: 'user', content: [{ text: JSON.stringify(receipt('quoted')) }] } },
            { ...receipt('started'), payload: { ...receipt('started').payload, type: 'item_started' } }, receipt('real')));
        expect(await reader.read({ ...source, id: 'other' })).toEqual([]);
        expect(await reader.read(source)).toEqual(['real']);
        await writeFile(path, lines({ type: 'session_meta', payload: { id: 'thread', session_id: 'other' } }, receipt('wrong-file')));
        expect(await reader.read(source)).toEqual([]);
    });
    it('rescans after atomic replacement and rejects symlinks', async () => {
        const { path, source, reader } = await fixture();
        await writeFile(path, lines(meta(), receipt('first')));
        expect(await reader.read(source)).toEqual(['first']);
        await writeFile(path + '.new', lines(meta(), receipt('replacement')));
        await rename(path + '.new', path);
        expect(await reader.read(source)).toEqual(['replacement']);
        await symlink(path, path + '.link');
        await expect(reader.read({ ...source, path: path + '.link' })).rejects.toThrow();
    });
    it('bounds large records and continues scanning without treating suffixes as records', async () => {
        const { path, source, reader } = await fixture();
        await writeFile(path, lines(meta()) + 'x'.repeat(33 * 1024 * 1024) + lines(receipt('not-a-line')) + lines(receipt('real')));
        expect(await reader.read(source)).toEqual([]);
        expect(reader.hasMore).toBe(true);
        expect(await reader.read(source)).toEqual(['real']);
        expect(reader.hasMore).toBe(false);
        expect(reader.needsHistory).toBe(true);
    });
});

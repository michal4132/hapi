import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { record, string } from './gateway';

/** Incremental receipt recovery, independent of the retained/compacted context.
 * Only native completed UserMessage events with an exact client ID are proof.
 * Never infer delivery from text, queue absence, or assistant activity. */
export class CodexDeliveryReceipts {
    private path?: string;
    private identity?: string;
    private offset = 0;
    private mtime = 0;
    private partial = Buffer.alloc(0);
    private first = true;
    private verified = false;
    private work: Promise<unknown> = Promise.resolve();
    hasMore = false;
    needsHistory = false;

    constructor(private readonly threadId: string) {}

    read(thread: unknown, acceptBatch?: (id: string, content: unknown) => Promise<boolean> | undefined): Promise<string[]> {
        const next = this.work.catch(() => {}).then(() => this.scan(thread, acceptBatch));
        this.work = next;
        return next;
    }

    private async scan(thread: unknown, acceptBatch?: (id: string, content: unknown) => Promise<boolean> | undefined): Promise<string[]> {
        const source = record(thread); const path = string(source.path);
        if (source.id !== this.threadId || !path || !isAbsolute(path)) return [];
        const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const ids = new Set<string>();
        try {
            const stat = await handle.stat();
            if (!stat.isFile()) return [];
            const identity = `${stat.dev}:${stat.ino}`;
            if (path !== this.path || identity !== this.identity || stat.size < this.offset
                || (stat.size === this.offset && stat.mtimeMs !== this.mtime)) {
                this.offset = 0; this.partial = Buffer.alloc(0); this.first = true; this.verified = false;
                this.needsHistory = false;
            }
            this.path = path; this.identity = identity; this.mtime = stat.mtimeMs;
            const buffer = Buffer.alloc(64 * 1024);
            // Stream large rollouts without holding history or image payloads in
            // memory. Bound each pass; the next recovery continues at the offset.
            const endOffset = Math.min(stat.size, this.offset + 32 * 1024 * 1024);
            while (this.offset < endOffset) {
                const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, endOffset - this.offset), this.offset);
                if (!bytesRead) break;
                this.offset += bytesRead;
                const chunk = Buffer.concat([this.partial, buffer.subarray(0, bytesRead)]);
                let start = 0; let end: number;
                while ((end = chunk.indexOf(10, start)) !== -1) {
                    const line = chunk.subarray(start, end); start = end + 1;
                    let event: Record<string, unknown>;
                    try { event = record(JSON.parse(line.toString('utf8'))); }
                    catch { this.needsHistory = true; if (this.first) { this.first = false; this.verified = false; } continue; }
                    const payload = record(event.payload);
                    if (this.first) {
                        this.first = false;
                        const identities = [string(payload.id), string(payload.session_id)].filter(Boolean);
                        this.verified = event.type === 'session_meta' && identities.length > 0
                            && identities.every(id => id === this.threadId);
                        if (!this.verified) this.needsHistory = true;
                        continue;
                    }
                    if (!this.verified || event.type !== 'event_msg' || payload.type !== 'item_completed'
                        || payload.thread_id !== this.threadId || !string(payload.turn_id)) continue;
                    const item = record(payload.item); const id = string(item.client_id);
                    if (item.type !== 'UserMessage' || !string(item.id) || !id) continue;
                    // A batched native id identifies several possible versions. Only the
                    // version whose content was accepted can acknowledge its hub rows.
                    const accepted = acceptBatch?.(id, item.content);
                    if (accepted === undefined) ids.add(id);
                    else if (!await accepted) this.needsHistory = true;
                }
                this.partial = Buffer.from(chunk.subarray(start));
                // A huge line cannot be a small native receipt; skip it through
                // its newline, without interpreting a suffix as a new record.
                if (this.partial.length > 1024 * 1024) {
                    this.partial = Buffer.from('!'); this.needsHistory = true;
                }
            }
            this.hasMore = this.offset < stat.size;
            return [...ids];
        } finally { await handle.close(); }
    }
}

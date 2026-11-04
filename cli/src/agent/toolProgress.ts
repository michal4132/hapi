/** Publish the latest update per tool at most once per 250 ms window. */
export class ToolProgressBatcher {
    private readonly pending = new Map<string, { publish: () => void; timer: ReturnType<typeof setTimeout> }>();

    queue(id: string, publish: () => void): void {
        const pending = this.pending.get(id);
        if (pending) {
            pending.publish = publish;
            return;
        }
        const timer = setTimeout(() => this.flush(id), 250);
        timer.unref();
        this.pending.set(id, { publish, timer });
    }

    /** Publish immediately, optionally replacing the pending update with a final snapshot. */
    flush(id: string, publish = this.pending.get(id)?.publish): void {
        this.cancel(id);
        publish?.();
    }

    cancel(id: string): void {
        clearTimeout(this.pending.get(id)?.timer);
        this.pending.delete(id);
    }

    clear(): void {
        for (const id of this.pending.keys()) this.cancel(id);
    }
}

const MAX_PREVIEW_LENGTH = 128_000;

/** Bound live messages only; adapters retain their full output for final results. */
export function commandOutputPreview(output: string): string {
    if (output.length <= MAX_PREVIEW_LENGTH) return output;
    let start = output.length - MAX_PREVIEW_LENGTH;
    // A slice must not split a UTF-16 surrogate pair.
    const previous = output.charCodeAt(start - 1);
    const first = output.charCodeAt(start);
    if (previous >= 0xd800 && previous <= 0xdbff && first >= 0xdc00 && first <= 0xdfff) start++;
    return '… earlier output omitted from live preview …\n' + output.slice(start);
}

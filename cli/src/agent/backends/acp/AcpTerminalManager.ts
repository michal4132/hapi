import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { ToolProgressBatcher } from '@/agent/toolProgress';
import { killProcessTreeByPid } from '@/utils/process';

const createSchema = z.object({
    sessionId: z.string().min(1),
    command: z.string().min(1),
    args: z.array(z.string()).default([]),
    cwd: z.string().optional(),
    env: z.array(z.object({ name: z.string().min(1), value: z.string() })).default([]),
    outputByteLimit: z.number().int().min(0).max(16 * 1024 * 1024).default(4 * 1024 * 1024),
});
const referenceSchema = z.object({ sessionId: z.string().min(1), terminalId: z.string().min(1) });

export type AcpTerminalCommand = z.infer<typeof createSchema> & { cwd: string };
export type AcpTerminalOutput = {
    output: string;
    truncated: boolean;
    exitStatus?: { exitCode: number | null; signal: string | null };
};
type Terminal = {
    sessionId: string;
    child: ChildProcess;
    snapshot: AcpTerminalOutput;
    exited: Promise<NonNullable<AcpTerminalOutput['exitStatus']>>;
};

/** ACP v1 client-owned terminals. All commands pass through HAPI's permission policy. */
export class AcpTerminalManager {
    private readonly terminals = new Map<string, Terminal>();
    private readonly outputUpdates = new ToolProgressBatcher();
    private readonly sessionEpochs = new Map<string, number>();
    private closed = false;

    constructor(private readonly options: {
        sessionCwd: (sessionId: string) => string | undefined;
        authorize: (id: string, command: AcpTerminalCommand) => Promise<void>;
        onOutput: (sessionId: string, id: string, output: AcpTerminalOutput) => void;
        env?: NodeJS.ProcessEnv;
    }) {}

    async create(params: unknown): Promise<{ terminalId: string }> {
        const parsed = createSchema.parse(params);
        const sessionCwd = this.options.sessionCwd(parsed.sessionId);
        if (!sessionCwd || this.closed) throw new Error('Unknown or closed ACP session');
        const epoch = this.sessionEpochs.get(parsed.sessionId);
        const command = { ...parsed, cwd: parsed.cwd ?? sessionCwd };
        if (!isAbsolute(command.cwd)) throw new Error('Terminal cwd must be absolute');
        const id = randomUUID();
        await this.options.authorize(id, command);
        if (this.closed || this.options.sessionCwd(command.sessionId) !== sessionCwd
            || this.sessionEpochs.get(command.sessionId) !== epoch) {
            throw new Error('ACP session closed or cancelled while awaiting terminal permission');
        }
        const child = spawn(command.command, command.args, {
            cwd: command.cwd,
            env: { ...(this.options.env ?? process.env), ...Object.fromEntries(command.env.map(entry => [entry.name, entry.value])) },
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: process.platform !== 'win32',
            windowsHide: true,
        });
        let resolveExit!: (status: NonNullable<AcpTerminalOutput['exitStatus']>) => void;
        const terminal: Terminal = {
            sessionId: command.sessionId, child, snapshot: { output: '', truncated: false },
            exited: new Promise(resolve => { resolveExit = resolve; }),
        };
        this.terminals.set(id, terminal);
        const publish = () => {
            this.options.onOutput(terminal.sessionId, id, terminal.snapshot);
        };
        const append = (text: string) => {
            const bytes = Buffer.from(terminal.snapshot.output + text);
            let start = Math.max(0, bytes.length - command.outputByteLimit);
            // Never retain the middle of a UTF-8 character.
            while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
            terminal.snapshot = {
                ...terminal.snapshot,
                output: bytes.subarray(start).toString('utf8'),
                truncated: terminal.snapshot.truncated || start > 0,
            };
            this.outputUpdates.queue(id, publish);
        };
        const finish = (exitCode: number | null, signal: string | null) => {
            if (terminal.snapshot.exitStatus) return;
            const exitStatus = { exitCode, signal };
            terminal.snapshot = { ...terminal.snapshot, exitStatus };
            this.outputUpdates.flush(id, publish);
            resolveExit(exitStatus);
        };
        child.stdout!.setEncoding('utf8').on('data', append);
        child.stderr!.setEncoding('utf8').on('data', append);
        child.on('error', error => { append(error.message); finish(127, null); });
        child.on('close', finish);
        publish();
        return { terminalId: id };
    }

    output(params: unknown): AcpTerminalOutput {
        return this.get(params).terminal.snapshot;
    }

    async waitForExit(params: unknown): Promise<NonNullable<AcpTerminalOutput['exitStatus']>> {
        return this.get(params).terminal.exited;
    }

    async kill(params: unknown): Promise<Record<string, never>> {
        await this.stop(this.get(params).terminal);
        return {};
    }

    async release(params: unknown): Promise<Record<string, never>> {
        const { id, terminal } = this.get(params);
        await this.stop(terminal);
        this.outputUpdates.cancel(id);
        this.terminals.delete(id);
        return {};
    }

    async close(): Promise<void> {
        this.closed = true;
        await Promise.all([...this.terminals.values()].map(terminal => this.stop(terminal)));
        this.outputUpdates.clear();
        this.terminals.clear();
    }

    async cancelSession(sessionId: string): Promise<void> {
        this.sessionEpochs.set(sessionId, (this.sessionEpochs.get(sessionId) ?? 0) + 1);
        await Promise.all([...this.terminals.values()]
            .filter(terminal => terminal.sessionId === sessionId).map(terminal => this.stop(terminal)));
    }

    private get(params: unknown): { id: string; terminal: Terminal } {
        const { sessionId, terminalId } = referenceSchema.parse(params);
        const terminal = this.terminals.get(terminalId);
        if (!terminal || terminal.sessionId !== sessionId) throw new Error('Unknown ACP terminal');
        return { id: terminalId, terminal };
    }

    private async stop(terminal: Terminal): Promise<void> {
        if (terminal.snapshot.exitStatus) return;
        if (!terminal.child.pid) { await terminal.exited; return; }
        if (process.platform === 'win32') {
            await killProcessTreeByPid(terminal.child.pid, true);
        } else {
            const signal = (value: NodeJS.Signals) => {
                try { process.kill(-terminal.child.pid!, value); }
                catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
            };
            signal('SIGTERM');
            const timer = setTimeout(() => signal('SIGKILL'), 1000);
            try { await terminal.exited; }
            finally { clearTimeout(timer); }
        }
        await terminal.exited;
    }
}

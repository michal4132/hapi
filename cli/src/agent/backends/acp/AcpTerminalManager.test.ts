import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcpTerminalManager, type AcpTerminalOutput } from './AcpTerminalManager';

const managers: AcpTerminalManager[] = [];
afterEach(async () => { await Promise.all(managers.splice(0).map(manager => manager.close())); });

function setup(authorize = vi.fn(async () => {})) {
    const outputs: AcpTerminalOutput[] = [];
    const manager = new AcpTerminalManager({
        sessionCwd: id => id === 'session' ? process.cwd() : undefined,
        authorize,
        onOutput: (_session, _id, output) => outputs.push(output),
    });
    managers.push(manager);
    const create = async (script: string, extra: Record<string, unknown> = {}) => ({
        sessionId: 'session',
        ...await manager.create({ sessionId: 'session', command: process.execPath, args: ['-e', script], ...extra }),
    });
    return { manager, outputs, authorize, create };
}

describe('ACP client terminals', () => {
    it('streams repeated output before exit and preserves whitespace and exit status', async () => {
        const { manager, outputs, create } = setup();
        const terminal = await create("process.stdout.write('  tick\\n'); setTimeout(() => process.stdout.write('  tick\\n'), 350); setTimeout(() => process.exit(2), 1200)");
        await vi.waitFor(() => expect(outputs.some(value => value.output === '  tick\n  tick\n' && !value.exitStatus)).toBe(true));
        expect(manager.output(terminal).exitStatus).toBeUndefined();
        expect(await manager.waitForExit(terminal)).toEqual({ exitCode: 2, signal: null });
        expect(manager.output(terminal)).toEqual({ output: '  tick\n  tick\n', truncated: false, exitStatus: { exitCode: 2, signal: null } });
        await manager.release(terminal);
        expect(() => manager.output(terminal)).toThrow('Unknown ACP terminal');
        expect(outputs.at(-1)?.output).toBe('  tick\n  tick\n');
    });

    it('bounds output on UTF-8 character boundaries and decodes split chunks', async () => {
        const { manager, create } = setup();
        const terminal = await create("const b = Buffer.from('aé🙂xyz'); process.stdout.write(b.subarray(0,4)); setTimeout(() => process.stdout.end(b.subarray(4)), 30)", { outputByteLimit: 6 });
        await manager.waitForExit(terminal);
        expect(manager.output(terminal)).toMatchObject({ output: 'xyz', truncated: true });
    });

    it('honors a zero-byte output limit', async () => {
        const { manager, create } = setup();
        const terminal = await create("process.stdout.end('output')", { outputByteLimit: 0 });
        await manager.waitForExit(terminal);
        expect(manager.output(terminal)).toMatchObject({ output: '', truncated: true });
    });

    it('passes arguments and environment literally, and captures stderr', async () => {
        const { manager, authorize, create } = setup();
        const terminal = await create("process.stderr.write(process.argv[1] + process.env.HAPI_TERMINAL_TEST)", {
            args: ['-e', 'process.stderr.write(process.argv[1] + process.env.HAPI_TERMINAL_TEST)', '$(echo injected)'],
            env: [{ name: 'HAPI_TERMINAL_TEST', value: '\n spaced \n' }],
        });
        await manager.waitForExit(terminal);
        expect(manager.output(terminal).output).toBe('$(echo injected)\n spaced \n');
        expect(authorize).toHaveBeenCalledWith(terminal.terminalId, expect.objectContaining({
            cwd: process.cwd(), env: [{ name: 'HAPI_TERMINAL_TEST', value: '\n spaced \n' }],
        }));
    });

    it('rejects unknown sessions and denied execution before spawning', async () => {
        const denied = setup(vi.fn(async () => { throw new Error('denied'); }));
        await expect(denied.create('process.exit(0)')).rejects.toThrow('denied');
        expect(denied.outputs).toEqual([]);
        await expect(denied.create('process.exit(0)', { sessionId: 'other' })).rejects.toThrow('Unknown');
        expect(denied.authorize).toHaveBeenCalledTimes(1);
    });

    it('isolates terminal operations by session', async () => {
        const { manager, create } = setup();
        const terminal = await create('process.exit(0)');
        const wrong = { ...terminal, sessionId: 'other' };
        expect(() => manager.output(wrong)).toThrow('Unknown');
        await expect(manager.kill(wrong)).rejects.toThrow('Unknown');
        await expect(manager.release(wrong)).rejects.toThrow('Unknown');
        await expect(manager.waitForExit(wrong)).rejects.toThrow('Unknown');
        expect(await manager.waitForExit(terminal)).toMatchObject({ exitCode: 0 });
    });

    it('kills a running command while retaining its output until release', async () => {
        const { manager, create } = setup();
        const terminal = await create("process.stdout.write('ready\\n'); setInterval(() => {}, 1000)");
        await vi.waitFor(() => expect(manager.output(terminal).output).toBe('ready\n'));
        await manager.kill(terminal);
        expect(await manager.waitForExit(terminal)).toHaveProperty('exitCode');
        expect(manager.output(terminal).output).toBe('ready\n');
    });

    it('settles waiters on release and disconnect', async () => {
        const { manager, create } = setup();
        const first = await create('setInterval(() => {}, 1000)');
        const firstExit = manager.waitForExit(first);
        await manager.release(first);
        expect(await firstExit).toHaveProperty('signal');
        const second = await create('setInterval(() => {}, 1000)');
        const secondExit = manager.waitForExit(second);
        await manager.close();
        expect(await secondExit).toHaveProperty('signal');
        await expect(create('process.exit(0)')).rejects.toThrow('closed');
    });

    it('does not launch a command approved after disconnect', async () => {
        let allow!: () => void;
        const { manager, create, outputs } = setup(vi.fn(() => new Promise<void>(resolve => { allow = resolve; })));
        const pending = create('process.exit(0)');
        await manager.close();
        allow();
        await expect(pending).rejects.toThrow('closed');
        expect(outputs).toEqual([]);
    });

    it('does not launch a command approved after cancellation', async () => {
        let allow!: () => void;
        const { manager, create, outputs } = setup(vi.fn(() => new Promise<void>(resolve => { allow = resolve; })));
        const pending = create('process.exit(0)');
        await manager.cancelSession('session');
        allow();
        await expect(pending).rejects.toThrow('cancelled');
        expect(outputs).toEqual([]);
    });

    it.skipIf(process.platform === 'win32')('escalates termination for commands that ignore SIGTERM', async () => {
        const { manager, create } = setup();
        const terminal = await create("process.on('SIGTERM', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000)");
        await vi.waitFor(() => expect(manager.output(terminal).output).toBe('ready'));
        await manager.kill(terminal);
        expect(await manager.waitForExit(terminal)).toEqual({ exitCode: null, signal: 'SIGKILL' });
    });

    it('returns a failed exit for an executable that cannot be started', async () => {
        const { manager, create } = setup();
        const terminal = await create('', { command: '/nonexistent/hapi-terminal-test' });
        expect(await manager.waitForExit(terminal)).toEqual({ exitCode: 127, signal: null });
        expect(manager.output(terminal).output).toContain('ENOENT');
    });
});

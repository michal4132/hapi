import { parseToolCallLifetimeId } from './toolCallLifetimes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentMessage, PermissionRequest } from '@/agent/types';
import { AcpSdkBackend } from './AcpSdkBackend';
import { AcpStdioTransport } from './AcpStdioTransport';
import { createKimiBackend } from '@/kimi/utils/kimiBackend';

const backends: AcpSdkBackend[] = [];
afterEach(async () => {
    await Promise.all(backends.splice(0).map(backend => backend.disconnect()));
    vi.restoreAllMocks();
});

async function setup(useKimi = true) {
    const requests = new Map<string, (params: unknown) => Promise<unknown>>();
    let notify!: (method: string, params: unknown) => void;
    let prompt: () => Promise<unknown> = async () => ({ stopReason: 'end_turn' });
    const transport = {
        onNotification: (fn: typeof notify) => { notify = fn; },
        onStderrError: () => {},
        registerRequestHandler: (method: string, fn: (params: unknown) => Promise<unknown>) => requests.set(method, fn),
        sendNotification: vi.fn(),
        sendRequest: vi.fn(async (method: string, _params: unknown) => {
            if (method === 'initialize') return { protocolVersion: 1 };
            if (method === 'session/new') return { sessionId: 'session' };
            if (method === 'session/prompt') return prompt();
            return {};
        }),
        close: async () => {},
    };
    vi.spyOn(AcpStdioTransport, 'create').mockResolvedValue(transport as unknown as AcpStdioTransport);
    const backend = useKimi ? createKimiBackend() : new AcpSdkBackend({ command: 'other' });
    backends.push(backend);
    await backend.initialize();
    await backend.newSession({ cwd: process.cwd(), mcpServers: [] });
    const permissions: PermissionRequest[] = [];
    backend.onPermissionRequest(request => {
        permissions.push(request);
        void backend.respondToPermission(request.sessionId, request, { outcome: 'selected', optionId: 'allow' });
    });
    return { backend, transport, permissions,
        request: async (method: string, params: Record<string, unknown>) => requests.get(method)!({ sessionId: 'session', ...params }),
        update: (update: Record<string, unknown>) => notify('session/update', { sessionId: 'session', update }),
        onPrompt: (fn: typeof prompt) => { prompt = fn; },
    };
}

describe('ACP terminal output in Kimi command cards', () => {
    it('advertises terminals only for the enabled backend', async () => {
        const kimi = await setup();
        expect(kimi.transport.sendRequest).toHaveBeenCalledWith('initialize', expect.objectContaining({
            clientCapabilities: expect.objectContaining({ terminal: true }),
        }));
        const other = await setup(false);
        expect(other.transport.sendRequest).toHaveBeenCalledWith('initialize', expect.objectContaining({
            clientCapabilities: expect.objectContaining({ terminal: false }),
        }));
    });

    it.each([true, false])('streams Kimi output and preserves the released terminal (final reference: %s)', async (includeFinalReference) => {
        const fixture = await setup();
        const messages: AgentMessage[] = [];
        fixture.onPrompt(async () => {
            // Kimi lazily creates the tool while streaming JSON arguments.
            fixture.update({ sessionUpdate: 'tool_call', toolCallId: '1:bash', title: 'Bash', kind: 'execute', status: 'pending',
                content: [{ type: 'content', content: { type: 'text', text: '{"command":' } }] });
            fixture.update({ sessionUpdate: 'tool_call_update', toolCallId: '1:bash', status: 'in_progress',
                rawInput: { command: 'print ticks' }, title: 'Bash', kind: 'execute',
                content: [{ type: 'content', content: { type: 'text', text: '{"command":"print ticks"}' } }] });
            const terminal = await fixture.request('terminal/create', { command: process.execPath,
                args: ['-e', "process.stdout.write('tick\\n'); setTimeout(() => process.stdout.write('tick\\n'), 350); setTimeout(() => process.exit(2), 1200)"] }) as { terminalId: string };
            fixture.update({ sessionUpdate: 'tool_call_update', toolCallId: '1:bash', content: [{ type: 'terminal', ...terminal }] });
            await vi.waitFor(() => expect(messages.some(message => message.type === 'tool_call'
                && JSON.stringify(message.progress) === JSON.stringify({ stdout: 'tick\ntick\n' }))).toBe(true));
            expect(messages.some(message => message.type === 'tool_result')).toBe(false);
            expect(await fixture.request('terminal/wait_for_exit', terminal)).toEqual({ exitCode: 2, signal: null });
            expect(await fixture.request('terminal/output', terminal)).toMatchObject({ output: 'tick\ntick\n', truncated: false });
            // Kimi releases the process handle before emitting its final tool result.
            await fixture.request('terminal/release', terminal);
            await expect(fixture.request('terminal/output', terminal)).rejects.toThrow('Unknown');
            fixture.update({ sessionUpdate: 'tool_call_update', toolCallId: '1:bash', status: 'failed',
                ...(includeFinalReference ? { content: [{ type: 'terminal', ...terminal }] } : {}) });
            return { stopReason: 'end_turn' };
        });
        await fixture.backend.prompt('session', [{ type: 'text', text: 'run' }], message => messages.push(message));
        const toolCallId = messages.find(message => message.type === 'tool_call')?.id;
        expect(parseToolCallLifetimeId(toolCallId ?? '')).toBe('1:bash');
        const progress = messages.filter(message => message.type === 'tool_call' && message.progress !== undefined);
        expect(progress.length).toBeGreaterThan(1);
        expect(progress.every(message => message.type === 'tool_call' && message.id === toolCallId
            && JSON.stringify(message.input) === '{"command":"print ticks"}')).toBe(true);
        expect(messages.filter(message => message.type === 'tool_result')).toEqual([
            { type: 'tool_result', id: toolCallId, output: { stdout: 'tick\ntick\n', exitCode: 2 }, status: 'failed' },
        ]);
        expect(fixture.permissions).toHaveLength(1);
        expect(fixture.permissions[0].rawInput).toMatchObject({ command: [process.execPath, '-e', expect.any(String)], cwd: process.cwd(), env: [] });
    });

    it('rejects terminal execution when HAPI denies permission', async () => {
        const fixture = await setup();
        fixture.backend.onPermissionRequest(request => {
            void fixture.backend.respondToPermission(request.sessionId, request, { outcome: 'selected', optionId: 'reject' });
        });
        await expect(fixture.request('terminal/create', { command: process.execPath, args: ['-e', 'process.exit(0)'] }))
            .rejects.toThrow('not approved');
    });

    it.each([true, false])('bounds live previews while retaining terminal output and final results (attach early: %s)', async attachEarly => {
        const fixture = await setup();
        const messages: AgentMessage[] = [];
        const output = 'start\n' + 'x'.repeat(140_000) + '\n  latest\n';
        fixture.onPrompt(async () => {
            fixture.update({ sessionUpdate: 'tool_call', toolCallId: 'large', title: 'Bash', kind: 'execute',
                status: 'in_progress', rawInput: { command: 'print large output' } });
            const terminal = await fixture.request('terminal/create', { command: process.execPath,
                args: ['-e', "process.stdout.write('start\\n' + 'x'.repeat(140_000) + '\\n  latest\\n'); setTimeout(() => {}, 1200)"] }) as { terminalId: string };
            const content = [{ type: 'terminal', ...terminal }];
            if (!attachEarly) {
                await vi.waitFor(async () => {
                    expect(await fixture.request('terminal/output', terminal)).toMatchObject({ output });
                });
            }
            fixture.update({ sessionUpdate: 'tool_call_update', toolCallId: 'large', content });
            const preview = '… earlier output omitted from live preview …\n' + output.slice(-128_000);
            await vi.waitFor(() => expect(messages.some(message => message.type === 'tool_call'
                && (message.progress as { stdout?: string } | undefined)?.stdout === preview)).toBe(true));
            expect(messages.some(message => message.type === 'tool_result')).toBe(false);
            expect(await fixture.request('terminal/output', terminal)).toMatchObject({ output, truncated: false });
            await fixture.request('terminal/wait_for_exit', terminal);
            await fixture.request('terminal/release', terminal);
            fixture.update({ sessionUpdate: 'tool_call_update', toolCallId: 'large', status: 'completed', content });
            return { stopReason: 'end_turn' };
        });
        await fixture.backend.prompt('session', [{ type: 'text', text: 'run' }], message => messages.push(message));
        expect(messages.find(message => message.type === 'tool_result')).toMatchObject({
            id: messages.find(message => message.type === 'tool_call')?.id, output: { stdout: output, exitCode: 0 }, status: 'completed',
        });
    });

    it('cancels a running terminal with its prompt', async () => {
        const fixture = await setup();
        const terminal = await fixture.request('terminal/create', { command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'] }) as { terminalId: string };
        const exited = fixture.request('terminal/wait_for_exit', terminal);
        await fixture.backend.cancelPrompt('session');
        expect(await exited).toHaveProperty('exitCode');
        expect(fixture.transport.sendNotification).toHaveBeenCalledWith('session/cancel', { sessionId: 'session' });
    });

    it('creates terminals after reconnecting the backend', async () => {
        const fixture = await setup();
        await fixture.backend.disconnect();
        await fixture.backend.initialize();
        await fixture.backend.loadSession({ sessionId: 'session', cwd: process.cwd(), mcpServers: [] });
        const terminal = await fixture.request('terminal/create', { command: process.execPath,
            args: ['-e', "process.stdout.write('reconnected')"] }) as { terminalId: string };
        expect(await fixture.request('terminal/wait_for_exit', terminal)).toMatchObject({ exitCode: 0 });
        expect(await fixture.request('terminal/output', terminal)).toMatchObject({ output: 'reconnected' });
    });
});

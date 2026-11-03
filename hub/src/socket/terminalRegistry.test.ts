import { describe, it, expect } from 'bun:test'
import { TerminalRegistry } from './terminalRegistry'

describe('TerminalRegistry', () => {
    it('releases viewer and session quotas when a terminal is removed', () => {
        const reg = new TerminalRegistry()
        const entry = reg.register('t1', 's1', 'sock1', 'cli1')
        expect(reg.remove('t1')).toEqual(entry)
        expect(reg.get('t1')).toBeNull()
        expect(reg.countForSocket('sock1')).toBe(0)
        expect(reg.countForSession('s1')).toBe(0)
        expect(reg.removeByCliSocket('cli1')).toEqual([])
    })

    it('replaces the viewer on reattachment without consuming another session slot', () => {
        const reg = new TerminalRegistry()
        reg.register('t1', 's1', 'sockA', 'cli1')
        reg.register('t1', 's1', 'sockB', 'cli1')
        expect(reg.get('t1')?.socketId).toBe('sockB')
        expect(reg.countForSocket('sockA')).toBe(0)
        expect(reg.countForSocket('sockB')).toBe(1)
        expect(reg.countForSession('s1')).toBe(1)
    })

    it('detaches terminals on web disconnect without releasing their resources', () => {
        const reg = new TerminalRegistry()
        reg.register('t1', 's1', 'sock1', 'cli1')
        reg.register('t2', 's1', 'sock1', 'cli1')
        expect(reg.detachBySocket('sock1').map(entry => entry.terminalId)).toEqual(['t1', 't2'])
        expect(reg.countForSocket('sock1')).toBe(0)
        expect(reg.countForSession('s1')).toBe(2)
        expect(reg.get('t1')?.socketId).toBe('')
        expect(reg.get('t2')?.socketId).toBe('')
    })

    it('removes only the disconnected runner entries, including detached viewers', () => {
        const reg = new TerminalRegistry()
        reg.register('t1', 's1', 'sock1', 'cli1')
        reg.register('t2', 's2', 'sock2', 'cli1')
        reg.register('t3', 's3', 'sock3', 'cli2')
        reg.detachBySocket('sock2')
        expect(reg.removeByCliSocket('cli1').map(entry => entry.terminalId)).toEqual(['t1', 't2'])
        expect(reg.get('t1')).toBeNull()
        expect(reg.get('t2')).toBeNull()
        expect(reg.countForSocket('sock1')).toBe(0)
        expect(reg.countForSession('s1')).toBe(0)
        expect(reg.countForSession('s2')).toBe(0)
        expect(reg.get('t3')).not.toBeNull()
    })

    it('removes only the deleted session terminals including detached shells', () => {
        const reg = new TerminalRegistry()
        reg.register('t1', 's1', 'sock1', 'runner')
        reg.register('t2', 's2', 'sock2', 'runner')
        reg.detachBySocket('sock1')
        expect(reg.removeBySession('s1').map(entry => entry.terminalId)).toEqual(['t1'])
        expect(reg.get('t2')).not.toBeNull()
        reg.remove('t2')
    })
})

describe('TerminalRegistry disconnected viewers', () => {
    it('retains detached terminals until explicitly closed', () => {
        const reg = new TerminalRegistry()
        reg.register('t1', 's1', 'sock1', 'cli1')
        reg.detachBySocket('sock1')
        expect(reg.get('t1')?.socketId).toBe('')
        expect(reg.countForSocket('sock1')).toBe(0)
        expect(reg.countForSession('s1')).toBe(1)
        reg.register('t1', 's1', 'sock2', 'cli1')
        expect(reg.get('t1')?.socketId).toBe('sock2')
        reg.remove('t1')
        expect(reg.countForSession('s1')).toBe(0)
    })
})

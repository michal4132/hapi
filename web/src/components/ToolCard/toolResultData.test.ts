import { describe, expect, it } from 'vitest'
import { extractTextFromResult, extractCodexBashDisplay, terminalOutput, parseCodexBashOutput } from './toolResultData'

describe('terminal output fidelity', () => {
    it('normalizes nested Bash streams without losing whitespace or outer exit status', () => {
        expect(terminalOutput({ output: { stdout: '\n  result\n\n', stderr: 'warning  \n' }, exitCode: 2 })).toEqual({
            streams: [{ name: 'stdout', text: '\n  result\n\n' }, { name: 'stderr', text: 'warning  \n' }], exitCode: 2,
        })
    })

    it.each(['\n', '\n\n', '\n  indented\tvalue\n\n', '  trailing spaces  '])('preserves stream whitespace (%j)', text => {
        expect(terminalOutput({ stdout: text, stderr: text, exit_code: 2 })).toEqual({
            streams: [{ name: 'stdout', text }, { name: 'stderr', text }], exitCode: 2,
        })
        expect(terminalOutput([{ type: 'text', text }]).streams).toEqual([{ name: 'stdout', text }])
        expect(extractTextFromResult({ result: { data: { content: text } } })).toBe(text)
    })

    it('preserves legacy transcripts and their parsed output separately', () => {
        const output = '\n  first\n\nlast\n'
        const transcript = `Exit code: 2\nWall time: 1.5s\nOutput:\n${output}`
        expect(terminalOutput(transcript)).toEqual({ streams: [{ name: 'stdout', text: transcript }], exitCode: null })
        expect(parseCodexBashOutput(transcript)).toEqual({ exitCode: 2, wallTime: '1.5s', output })
    })
})

describe('extractTextFromResult', () => {
    it('returns string directly', () => {
        expect(extractTextFromResult('hello')).toBe('hello')
    })

    it('extracts text from content block array', () => {
        const result = [{ type: 'text', text: 'File created successfully' }]
        expect(extractTextFromResult(result)).toBe('File created successfully')
    })

    it('joins multiple content blocks', () => {
        const result = [
            { type: 'text', text: 'Line 1' },
            { type: 'text', text: 'Line 2' }
        ]
        expect(extractTextFromResult(result)).toBe('Line 1\nLine 2')
    })

    it('extracts from object with content field', () => {
        expect(extractTextFromResult({ content: 'done' })).toBe('done')
    })

    it('extracts from object with text field', () => {
        expect(extractTextFromResult({ text: 'done' })).toBe('done')
    })

    it('extracts from object with output field', () => {
        expect(extractTextFromResult({ output: 'ok' })).toBe('ok')
    })

    it('extracts from object with error field', () => {
        expect(extractTextFromResult({ error: 'not found' })).toBe('not found')
    })

    it('returns null for null/undefined', () => {
        expect(extractTextFromResult(null)).toBeNull()
        expect(extractTextFromResult(undefined)).toBeNull()
    })

    it('strips tool_use_error tags', () => {
        const result = '<tool_use_error>Permission denied</tool_use_error>'
        expect(extractTextFromResult(result)).toBe('Permission denied')
    })
})

describe('extractCodexBashDisplay', () => {
    it('prefers stdout and keeps command metadata out of displayed output', () => {
        expect(extractCodexBashDisplay({
            command: '/bin/bash -lc pwd',
            cwd: '/tmp/project',
            stdout: '/tmp/project\n',
            exit_code: 0,
            status: 'completed'
        })).toEqual({
            stdout: '/tmp/project\n',
            stderr: null,
            exitCode: 0,
            status: 'completed'
        })
    })

    it('accepts legacy output as stdout fallback', () => {
        expect(extractCodexBashDisplay({
            output: 'ok\n',
            exitCode: 0
        })).toEqual({
            stdout: 'ok\n',
            stderr: null,
            exitCode: 0,
            status: null
        })
    })
})

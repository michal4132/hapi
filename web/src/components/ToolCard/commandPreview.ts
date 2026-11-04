import { isObject } from '@hapi/protocol'
import { getInputStringAny } from '@/lib/toolInputUtils'

/** Hide an explicit shell launcher in the summary; full input remains in details. */
export function commandPreview(input: unknown): string | null {
    if (isObject(input) && Array.isArray(input.command)) {
        const parts = input.command.filter((part): part is string => typeof part === 'string')
        const shell = parts[0]?.split(/[\\/]/).at(-1)
        if (shell && /^(?:sh|bash|zsh|dash|ksh|fish|pwsh|powershell(?:\.exe)?|cmd(?:\.exe)?)$/i.test(shell)
            && /^(?:-[a-z]*c|-command|\/c)$/i.test(parts[1] ?? '') && parts.length === 3) {
            return parts[2]
        }
        return parts.join(' ') || null
    }
    const command = getInputStringAny(input, ['command', 'cmd'])
    // Unwrap only an unambiguous single-quoted shell string. More complex shell
    // quoting stays verbatim; this is a display formatter, not a shell parser.
    const quoted = command?.match(/^(?:\/[^\s]+\/)?(?:bash|sh|zsh|dash|ksh) -[a-z]*c '([^']*)'$/)
    return quoted?.[1] ?? command
}

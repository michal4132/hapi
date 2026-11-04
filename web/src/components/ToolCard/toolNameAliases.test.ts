import { describe, expect, it } from 'vitest'
import { resolveToolNameAlias, TOOL_NAME_ALIASES } from './toolNameAliases'
import { getToolPresentation } from './knownTools'
import { isValidElement } from 'react'
import { WrenchIcon } from './icons'
import { getToolResultViewComponent } from './views/_results'

describe('TOOL_NAME_ALIASES', () => {
    it('maps every alias to a registered presentation and result view', () => {
        for (const [alias, canonical] of Object.entries(TOOL_NAME_ALIASES)) {
            const presentation = (toolName: string) => getToolPresentation({
                toolName, input: {}, result: null, description: null, metadata: null
            })
            const aliased = presentation(alias)
            const resolved = presentation(canonical)
            expect(aliased, `${alias} -> ${canonical} presentation`).toEqual(resolved)
            expect(isValidElement(resolved.icon) && resolved.icon.type).not.toBe(WrenchIcon)
            const view = getToolResultViewComponent(alias)
            expect(view, `${alias} -> ${canonical} result view`).toBe(getToolResultViewComponent(canonical))
            expect(view).not.toBe(getToolResultViewComponent('unknown_tool'))
        }
    })

    it('leaves exact names and unknown tools unchanged', () => {
        expect(resolveToolNameAlias('Bash')).toBe('Bash')
        expect(resolveToolNameAlias('CodexBash')).toBe('CodexBash')
        // 'read' is a real registry key (OpenCode v1), not an alias.
        expect(resolveToolNameAlias('read')).toBe('read')
        expect(resolveToolNameAlias('mcp__server__tool')).toBe('mcp__server__tool')
        expect(resolveToolNameAlias('some_unknown_tool')).toBe('some_unknown_tool')
    })
})

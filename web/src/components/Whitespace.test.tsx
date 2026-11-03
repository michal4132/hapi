import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { Whitespace } from './Whitespace'

describe('Whitespace', () => {
    it('preserves highlighted tokens, newlines, and original text', () => {
        const { container, rerender } = render(
            <code><Whitespace enabled><span style={{ color: 'red' }}>{'a \t'}</span><br />{'  b '}</Whitespace></code>
        )
        expect(container.querySelector('code')?.textContent).toBe('a \t  b ')
        expect(container.querySelector('span')?.style.color).toBe('red')
        expect(container.querySelector('br')).not.toBeNull()
        expect(container.querySelectorAll('[data-whitespace]')).toHaveLength(5)
        rerender(<code><Whitespace enabled={false}>{'a \t\n  b '}</Whitespace></code>)
        expect(container.querySelector('[data-whitespace]')).toBeNull()
        expect(container.textContent).toBe('a \t\n  b ')
    })
})

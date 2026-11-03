import { Children, cloneElement, isValidElement, useMemo, type ReactNode } from 'react'
import './Whitespace.css'

// Decorate text inside syntax tokens, preserving their styles and the original
// whitespace characters. Background images never enter selection or clipboard text.
function decorateWhitespace(node: ReactNode): ReactNode {
    if (typeof node === 'string') {
        return node.split(/([ \t])/).map((text, index) => (
            text === ' ' || text === '\t'
                ? <span key={index} data-whitespace={text === ' ' ? 'space' : 'tab'}>{text}</span>
                : text
        ))
    }
    if (Array.isArray(node)) return Children.map(node, decorateWhitespace)
    if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) {
        return cloneElement(node, {}, decorateWhitespace(node.props.children))
    }
    return node
}

export function Whitespace(props: { children: ReactNode; enabled: boolean }) {
    return useMemo(() => props.enabled ? decorateWhitespace(props.children) : props.children,
        [props.children, props.enabled])
}

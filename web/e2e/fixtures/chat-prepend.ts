import '/src/index.css'
import { ChatScrollPosition } from '../../src/lib/chat-scroll-position'
import { scrollChatToBottom, scrollChatToTopOffset, getChatScrollTop } from '../../src/lib/chat-scroll-geometry'

const viewport = document.querySelector<HTMLElement>('#viewport')!
const messages = document.querySelector<HTMLElement>('.happy-thread-messages')!
const position = new ChatScrollPosition()
let nextId = 0
let writes = 0
const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!
Object.defineProperty(viewport, 'scrollTop', {
    get: () => descriptor.get!.call(viewport),
    set: (value: number) => { writes++; descriptor.set!.call(viewport, value) }
})
function rows(count: number) {
    const fragment = document.createDocumentFragment()
    for (let i = 0; i < count; i++) {
        const row = document.createElement('div')
        row.id = `row-${nextId++}`
        row.style.height = '80px'
        row.textContent = row.id
        fragment.append(row)
    }
    return fragment
}
messages.append(rows(80))
viewport.scrollTop = -800
position.capture(viewport)
const anchor = Array.from(messages.children).find(row => {
    const rect = row.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    return rect.top >= bounds.top && rect.bottom <= bounds.bottom
}) as HTMLElement
Object.assign(window, {
    chatPrepend: {
        read: () => ({
            offset: anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
            nativeTop: viewport.scrollTop,
            logicalTop: getChatScrollTop(viewport),
            writes,
            height: viewport.scrollHeight,
            clientHeight: viewport.clientHeight,
            ids: Array.from(messages.children).map(row => row.id)
        }),
        prepend: (movement: number) => {
            const before = position.preparePrepend(viewport)
            // Native scrolling may continue between the store publication and
            // React's layout effect. It must survive the commit unchanged.
            descriptor.set!.call(viewport, viewport.scrollTop + movement)
            messages.prepend(rows(20))
            writes = 0
            position.commitPrepend(viewport, before)
            position.reconcile(viewport) // ResizeObserver / late scroll callback
        },
        search: () => {
            const offset = getChatScrollTop(viewport)
                + anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 120
            scrollChatToTopOffset(viewport, offset)
            position.capture(viewport)
        },
        bottom: () => scrollChatToBottom(viewport),
        expand: (above: boolean) => {
            const row = (above ? messages.firstElementChild : messages.lastElementChild) as HTMLElement
            row.style.height = '280px'
            writes = 0
            position.reconcile(viewport)
        },
        resize: (height: number) => {
            viewport.style.height = `${height}px`
            position.reconcile(viewport)
        }
    }
})

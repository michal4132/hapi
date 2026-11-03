import { createBrowserHistory } from '@tanstack/react-router'
import { createScreenHistory } from '../../src/lib/screenHistory'
import { getScreenBackTarget } from '../../src/lib/screenNavigation'

const initial = new URLSearchParams(location.search).get('initial')
if (initial) window.history.replaceState(null, '', initial)
const history = createScreenHistory(createBrowserHistory())
const display = document.querySelector('output')!
const render = () => { display.textContent = history.location.href }
history.subscribe(render)
render()
document.querySelector('#navigate')!.addEventListener('click', () => {
    history.push(document.querySelector<HTMLInputElement>('#destination')!.value)
})
document.querySelector('#arrow')!.addEventListener('click', () => {
    const current = new URL(history.location.href, location.origin)
    const parent = getScreenBackTarget(current.pathname, Object.fromEntries(current.searchParams))
    if (!parent) return
    const search = new URLSearchParams(parent.search).toString()
    history.replace(parent.to + (search ? `?${search}` : ''))
})
document.querySelector('#overlay')!.addEventListener('click', () => {
    const overlay = document.createElement('div')
    overlay.textContent = 'Image overlay open'
    overlay.id = 'image-overlay'
    document.body.append(overlay)
    const release = history.block({
        blockerFn: ({ action }) => {
            if (action !== 'BACK') return false
            overlay.remove()
            release()
            return true
        },
        enableBeforeUnload: false,
    })
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, useLocation } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createScreenHistory } from '@/lib/screenHistory'
import { useAppGoBack } from './useAppGoBack'

beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

function NavigationShell() {
    const goBack = useAppGoBack()
    const href = useLocation({ select: (location) => location.href })
    return (
        <>
            <button type="button" onClick={goBack}>Back</button>
            <output data-testid="location">{href}</output>
            <Outlet />
        </>
    )
}

async function renderHistory(initialEntries: string[]) {
    const history = createScreenHistory(createMemoryHistory({ initialEntries }))
    const rootRoute = createRootRoute({ component: NavigationShell })
    const route = createRoute({ getParentRoute: () => rootRoute, path: '$', component: () => null })
    const router = createRouter({ history, routeTree: rootRoute.addChildren([route]) })
    render(<RouterProvider router={router} />)
    await screen.findByRole('button', { name: 'Back' })
    return history
}

describe('useAppGoBack with router history', () => {
    it('returns to the screen parent instead of revisiting history', async () => {
        const history = await renderHistory(['/sessions'])
        act(() => history.push('/sessions/other-session'))
        act(() => history.push('/settings'))
        act(() => history.push('/sessions/session-1/file?path=README.md&tab=directories&query=readme'))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions/session-1/file?path=README.md&tab=directories&query=readme'))
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions/session-1/files?tab=directories&query=readme'))
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions/session-1'))
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions'))
        expect(history.length).toBe(4)
    })

    it('walks a direct link back to its parents without growing history', async () => {
        const history = await renderHistory(['/sessions/session-1/file?path=README.md&tab=directories&query=readme'])

        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions/session-1/files?tab=directories&query=readme'))
        expect(history.length).toBe(4)
        expect(history.canGoBack()).toBe(true)

        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions/session-1'))
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/sessions'))
        expect(history.length).toBe(4)
        expect(history.canGoBack()).toBe(false)
    })
})

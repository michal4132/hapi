import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, act, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/lib/i18n-context'
import { clearDraft, getDraft } from '@/lib/composer-drafts'
import { encodeBase64 } from '@/lib/utils'
import FilesPage from './files'
import type { GitStatusFiles } from '@/types/api'

const mocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    fileSearch: vi.fn(),
    getGitDiffFile: vi.fn(),
    readSessionFile: vi.fn(),
    sessionId: 'session-1',
    transferComposerDraftThenNavigate: vi.fn(async (
        _source: string,
        _target: string,
        navigate: () => void | Promise<void>,
    ) => {
        await navigate()
    }),
    sessionHeaderProps: null as null | {
        onSessionReopened?: (newSessionId: string) => void | Promise<void>
    },
    search: {} as { tab?: 'changes' | 'directories'; query?: string },
    fileSearchResult: null as null | {
        files: Array<{ fileName: string; filePath: string; fullPath: string; fileType: 'file' }>
        error: string | null
        isPathSearch: boolean
        isLoading: boolean
    },
    gitStatus: {
        status: null as null | GitStatusFiles,
        error: null as null | string,
        isLoading: false,
        refetch: vi.fn(),
    },
}))

vi.mock('@tanstack/react-router', () => ({
    useNavigate: () => mocks.navigate,
    useParams: () => ({ sessionId: mocks.sessionId }),
    useSearch: () => mocks.search,
}))

vi.mock('@/lib/composer-draft-transfer', () => ({
    transferComposerDraftThenNavigate: mocks.transferComposerDraftThenNavigate,
}))

vi.mock('@/lib/app-context', () => ({
    useAppContext: () => ({ api: {
        getGitDiffFile: mocks.getGitDiffFile,
        readSessionFile: mocks.readSessionFile,
    } }),
}))

vi.mock('@/hooks/useAppGoBack', () => ({
    useAppGoBack: () => vi.fn(),
}))

vi.mock('@/hooks/queries/useSession', () => ({
    useSession: () => ({
        session: {
            id: mocks.sessionId,
            metadata: { path: '/workspace/project' },
        },
    }),
}))

vi.mock('@/hooks/queries/useGitStatusFiles', () => ({
    useGitStatusFiles: () => mocks.gitStatus,
}))

vi.mock('@/hooks/queries/useSessionFileSearch', () => ({
    useSessionFileSearch: (...args: unknown[]) => {
        mocks.fileSearch(...args)
        if (mocks.fileSearchResult) {
            return {
                ...mocks.fileSearchResult,
                refetch: vi.fn(),
            }
        }
        return {
            files: [{
                fileName: '感言.ts',
                filePath: 'src',
                fullPath: 'src/感言.ts',
                fileType: 'file' as const,
            }],
            error: null,
            isPathSearch: false,
            isLoading: false,
            refetch: vi.fn(),
        }
    },
}))

vi.mock('@/components/SessionHeader', () => ({
    SessionHeader: (props: { onSessionReopened?: (newSessionId: string) => void | Promise<void> }) => {
        mocks.sessionHeaderProps = props
        return null
    },
}))

vi.mock('@/components/SessionFiles/DirectoryTree', () => ({
    DirectoryTree: () => null,
}))

function renderFilesPage() {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
        },
    })

    return render(
        <QueryClientProvider client={queryClient}>
            <I18nProvider>
                <FilesPage />
            </I18nProvider>
        </QueryClientProvider>
    )
}

// Most tests do not render git rows; only the changes-row suite installs a status.
beforeEach(() => {
    // jsdom has no layout; exercise the no-observer fallback unless a test
    // explicitly drives viewport visibility.
    vi.stubGlobal('IntersectionObserver', undefined)
    mocks.gitStatus = { status: null, error: null, isLoading: false, refetch: vi.fn() }
    mocks.fileSearchResult = null
    mocks.getGitDiffFile.mockReset().mockResolvedValue({
        success: true,
        stdout: '@@ -10 +10 @@\n-before\n+after\n',
    })
    mocks.readSessionFile.mockReset().mockResolvedValue({ success: true, content: encodeBase64('new file\n') })
})

afterEach(() => vi.unstubAllGlobals())

describe('FilesPage search navigation', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.sessionId = 'session-1'
        mocks.search = { tab: 'directories', query: '感' }
        mocks.fileSearchResult = null
        window.localStorage.clear()
        window.sessionStorage.clear()
    })

    it('restores the route query and carries it through file navigation', () => {
        renderFilesPage()

        const input = screen.getByRole('textbox')
        expect(input).toHaveValue('感')
        const sortButton = screen.getByRole('button', { name: 'Sort files' })
        const refreshButton = screen.getByRole('button', { name: 'Refresh filesystem view' })
        expect(sortButton.parentElement?.parentElement).toBe(input.parentElement)
        expect(input.parentElement?.nextElementSibling).toBe(refreshButton)
        expect(sortButton).toHaveClass('w-10', 'self-stretch')
        expect(refreshButton).toHaveClass('h-9', 'w-9')
        expect(mocks.fileSearch).toHaveBeenCalledWith(
            expect.anything(),
            'session-1',
            '感',
            { enabled: true },
        )

        fireEvent.click(screen.getByRole('button', { name: /感言\.ts/ }))
        expect(mocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/$sessionId/file',
            params: { sessionId: 'session-1' },
            search: {
                path: encodeBase64('src/感言.ts'),
                tab: 'directories',
                query: '感',
            },
            resetScroll: false,
        })

        fireEvent.change(input, { target: { value: '言' } })
        expect(mocks.navigate).toHaveBeenLastCalledWith({
            to: '/sessions/$sessionId/files',
            params: { sessionId: 'session-1' },
            search: {
                tab: 'directories',
                query: '言',
            },
            replace: true,
            resetScroll: false,
        })

        fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
        expect(mocks.navigate).toHaveBeenLastCalledWith({
            to: '/sessions/$sessionId/files',
            params: { sessionId: 'session-1' },
            search: { tab: 'directories' },
            replace: true,
            resetScroll: false,
        })
    })

    it('uses path-specific empty copy for an empty path search', () => {
        mocks.search.query = 'src/nope.ts'
        mocks.fileSearchResult = {
            files: [],
            error: null,
            isPathSearch: true,
            isLoading: false,
        }

        renderFilesPage()

        expect(screen.getByText('No files match your search in this path.')).toBeInTheDocument()
        expect(screen.queryByText('No files match your search.')).not.toBeInTheDocument()
    })
})

describe('FilesPage tab preference', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.sessionId = 'session-1'
        mocks.sessionHeaderProps = null
        mocks.search = {}
        window.localStorage.clear()
        window.sessionStorage.clear()
    })

    it('restores the globally remembered tab for a different session', () => {
        const firstRender = renderFilesPage()

        expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')

        fireEvent.click(screen.getByRole('tab', { name: 'Files' }))
        expect(window.localStorage.getItem('hapi-files-tab')).toBe('directories')
        firstRender.unmount()

        mocks.sessionId = 'session-2'
        renderFilesPage()

        expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
    })

    it('remembers Changes after the user switches back from Files', () => {
        window.localStorage.setItem('hapi-files-tab', 'directories')
        const firstRender = renderFilesPage()

        expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')

        fireEvent.click(screen.getByRole('tab', { name: 'Changes' }))
        expect(window.localStorage.getItem('hapi-files-tab')).toBe('changes')
        firstRender.unmount()

        renderFilesPage()

        expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')
    })

    it('uses an explicit route tab before the stored browser preference', () => {
        window.localStorage.setItem('hapi-files-tab', 'directories')
        mocks.search = { tab: 'changes' }

        renderFilesPage()

        expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')
        expect(window.localStorage.getItem('hapi-files-tab')).toBe('changes')
    })
})

describe('FilesPage reopen draft transfer', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.sessionId = 'session-1'
        mocks.sessionHeaderProps = null
        mocks.search = { tab: 'directories', query: '感' }
        window.localStorage.clear()
        window.sessionStorage.clear()
    })

    it('transfers the composer draft before navigating to a reopened files route', async () => {
        renderFilesPage()
        expect(mocks.sessionHeaderProps?.onSessionReopened).toEqual(expect.any(Function))

        await mocks.sessionHeaderProps!.onSessionReopened!('session-reopened')

        expect(mocks.transferComposerDraftThenNavigate).toHaveBeenCalledWith(
            'session-1',
            'session-reopened',
            expect.any(Function),
        )
        expect(mocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/$sessionId/files',
            params: { sessionId: 'session-reopened' },
            replace: true,
            resetScroll: false,
        })
    })

    it('preserves the directory scroll position across route remounts', () => {
        const firstRender = renderFilesPage()
        const firstScrollRegion = document.querySelector('[data-hapi-session-files-scroll="true"]') as HTMLElement
        firstScrollRegion.scrollTop = 87
        firstRender.unmount()

        renderFilesPage()
        const secondScrollRegion = document.querySelector('[data-hapi-session-files-scroll="true"]') as HTMLElement
        expect(secondScrollRegion.scrollTop).toBe(87)
    })
})

describe('FilesPage change errors', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.gitStatus = { status: null, error: null, isLoading: false, refetch: vi.fn() }
        mocks.search = { tab: 'changes', query: undefined }
        window.localStorage.clear()
        window.sessionStorage.clear()
    })

    it('collapses long Git status errors until clicked', () => {
        const tail = 'FULL GIT STATUS ERROR TAIL'
        const longError = `Command failed: git status --porcelain=v2 --branch --untracked-files=all ${'diagnostic '.repeat(30)}${tail}`
        mocks.gitStatus.error = longError

        renderFilesPage()

        const errorToggle = screen.getByRole('button', { name: /Show full error/ })
        expect(errorToggle).toHaveAttribute('aria-expanded', 'false')
        expect(errorToggle).toHaveTextContent('…')
        expect(errorToggle).not.toHaveTextContent(tail)

        fireEvent.click(errorToggle)
        expect(errorToggle).toHaveAttribute('aria-expanded', 'true')
        expect(errorToggle).toHaveTextContent(longError)

        fireEvent.click(errorToggle)
        expect(errorToggle).toHaveAttribute('aria-expanded', 'false')
        expect(errorToggle).not.toHaveTextContent(tail)
    })
})

describe('FilesPage file context menu', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.sessionId = 'session-1'
        mocks.search = { tab: 'directories', query: '感' }
        window.localStorage.clear()
        window.sessionStorage.clear()
        clearDraft('session-1')
    })

    it('adds a file to the composer draft and navigates back to the chat', () => {
        renderFilesPage()

        fireEvent.contextMenu(screen.getByRole('button', { name: /感言\.ts/ }))
        fireEvent.click(screen.getByRole('menuitem', { name: 'Add to composer' }))

        expect(getDraft('session-1')).toBe('`src/感言.ts`')
        expect(mocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/$sessionId',
            params: { sessionId: 'session-1' },
            resetScroll: false,
        })
    })

    it('copies the absolute path resolved from the session workspace', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true,
        })

        renderFilesPage()

        fireEvent.contextMenu(screen.getByRole('button', { name: /感言\.ts/ }))
        fireEvent.click(screen.getByRole('menuitem', { name: 'Copy absolute path' }))

        await vi.waitFor(() => {
            expect(writeText).toHaveBeenCalledWith('/workspace/project/src/感言.ts')
        })
    })
})

describe('FilesPage changes-row context menu', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.sessionId = 'session-1'
        mocks.search = {}
        mocks.gitStatus = {
            status: {
                stagedFiles: [],
                unstagedFiles: [{
                    fileName: 'README.md',
                    filePath: '',
                    fullPath: 'README.md',
                    status: 'modified',
                    isStaged: false,
                    linesAdded: 2,
                    linesRemoved: 1,
                }],
                branch: 'main',
                totalStaged: 0,
                totalUnstaged: 1,
            },
            error: null,
            isLoading: false,
            refetch: vi.fn(),
        }
        window.localStorage.clear()
        window.sessionStorage.clear()
        clearDraft('session-1')
    })

    it('opens the menu on a git change row and adds it to the composer', () => {
        renderFilesPage()

        fireEvent.contextMenu(screen.getByText('README.md').closest('button')!)
        fireEvent.click(screen.getByRole('menuitem', { name: 'Add to composer' }))

        expect(getDraft('session-1')).toBe('`README.md`')
        expect(mocks.navigate).toHaveBeenCalledWith({
            to: '/sessions/$sessionId',
            params: { sessionId: 'session-1' },
            resetScroll: false,
        })
    })

    it('shows inline diffs and toggles individual files without opening the file viewer', async () => {
        renderFilesPage()

        const row = screen.getByRole('button', { name: 'README.md' })
        expect(row).toHaveAttribute('aria-expanded', 'true')
        expect(await screen.findByText('+after')).toBeVisible()
        expect(mocks.getGitDiffFile).toHaveBeenCalledWith('session-1', 'README.md', false)
        const panel = document.getElementById(row.getAttribute('aria-controls')!)!
        expect(within(panel).getByText('-before')).toBeVisible()

        fireEvent.click(row)
        expect(row).toHaveAttribute('aria-expanded', 'false')
        expect(panel).not.toBeVisible()
        expect(screen.queryByText('+after')).not.toBeInTheDocument()
        expect(mocks.navigate).not.toHaveBeenCalled()

        fireEvent.click(row)
        expect(await screen.findByText('+after')).toBeVisible()
        expect(mocks.navigate).not.toHaveBeenCalled()

        fireEvent.click(screen.getByRole('button', { name: 'View file README.md' }))
        expect(mocks.navigate).toHaveBeenCalledWith(expect.objectContaining({
            to: '/sessions/$sessionId/file',
            search: { path: encodeBase64('README.md') },
        }))
    })

    it('keeps staged and unstaged diffs independent and supports expanding/collapsing all', async () => {
        const status = mocks.gitStatus.status!
        status.stagedFiles = [{ ...status.unstagedFiles[0], isStaged: true }]
        status.totalStaged = 1
        mocks.getGitDiffFile.mockImplementation(async (_session, _path, staged) => ({
            success: true,
            stdout: `@@ -1 +1 @@\n-before\n+${staged ? 'staged' : 'unstaged'}\n`,
        }))
        renderFilesPage()

        const staged = screen.getByRole('region', { name: 'Staged Changes (1)' })
        const unstaged = screen.getByRole('region', { name: 'Unstaged Changes (1)' })
        expect(await within(staged).findByText('+staged')).toBeVisible()
        expect(await within(unstaged).findByText('+unstaged')).toBeVisible()

        fireEvent.click(within(staged).getByRole('button', { name: 'README.md' }))
        expect(within(unstaged).getByText('+unstaged')).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
        expect(screen.queryByText('+unstaged')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDisabled()

        fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
        expect(await within(staged).findByText('+staged')).toBeVisible()
        expect(await within(unstaged).findByText('+unstaged')).toBeVisible()
        expect(mocks.navigate).not.toHaveBeenCalled()
    })

    it('defers loading expanded diffs until their cards approach the viewport', async () => {
        const callbacks: IntersectionObserverCallback[] = []
        const disconnect = vi.fn()
        vi.stubGlobal('IntersectionObserver', class {
            constructor(callback: IntersectionObserverCallback) { callbacks.push(callback) }
            observe = vi.fn()
            disconnect = disconnect
        })
        try {
            renderFilesPage()
            expect(mocks.getGitDiffFile).not.toHaveBeenCalled()
            act(() => callbacks[0]([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
            expect(await screen.findByText('+after')).toBeVisible()
            expect(disconnect).toHaveBeenCalled()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('refreshes visible diffs and reloads collapsed diffs when reopened', async () => {
        renderFilesPage()
        expect(await screen.findByText('+after')).toBeVisible()

        mocks.getGitDiffFile.mockResolvedValue({ success: true, stdout: '@@ -1 +1 @@\n-before\n+refreshed\n' })
        fireEvent.click(screen.getByRole('button', { name: 'Refresh filesystem view' }))
        expect(await screen.findByText('+refreshed')).toBeVisible()
        expect(mocks.gitStatus.refetch).toHaveBeenCalledOnce()

        fireEvent.click(screen.getByRole('button', { name: 'README.md' }))
        mocks.getGitDiffFile.mockClear()
        fireEvent.click(screen.getByRole('button', { name: 'Refresh filesystem view' }))
        expect(mocks.getGitDiffFile).not.toHaveBeenCalled()
        mocks.getGitDiffFile.mockResolvedValue({ success: true, stdout: '@@ -1 +1 @@\n-before\n+reopened\n' })
        fireEvent.click(screen.getByRole('button', { name: 'README.md' }))
        expect(await screen.findByText('+reopened')).toBeVisible()
    })

    it.each(['command', 'network'])('shows a per-file %s error and allows retry', async (failure) => {
        if (failure === 'command') mocks.getGitDiffFile.mockResolvedValueOnce({ success: false, stderr: 'Agent offline' })
        else mocks.getGitDiffFile.mockRejectedValueOnce(new Error('Agent offline'))
        renderFilesPage()

        expect(await screen.findByText(/Agent offline/)).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
        expect(await screen.findByText('+after')).toBeVisible()
    })

    it('shows untracked file contents as additions and refreshes them', async () => {
        mocks.gitStatus.status!.unstagedFiles[0].status = 'untracked'
        renderFilesPage()

        expect(await screen.findByText('+new file')).toBeVisible()
        expect(mocks.readSessionFile).toHaveBeenCalledWith('session-1', 'README.md')
        expect(mocks.getGitDiffFile).not.toHaveBeenCalled()
        mocks.readSessionFile.mockResolvedValue({ success: true, content: encodeBase64('updated file') })
        fireEvent.click(screen.getByRole('button', { name: 'Refresh filesystem view' }))
        expect(await screen.findByText('+updated file')).toBeVisible()
        expect(screen.getByText('\\ No newline at end of file')).toBeVisible()
    })

    it('handles an empty diff and binary untracked files without displaying binary data', async () => {
        mocks.getGitDiffFile.mockResolvedValue({ success: true, stdout: '' })
        const first = renderFilesPage()
        expect(await screen.findByText('No changes to display.')).toBeVisible()
        first.unmount()

        mocks.gitStatus.status!.unstagedFiles[0].status = 'untracked'
        mocks.readSessionFile.mockResolvedValue({ success: true, content: encodeBase64('\0binary') })
        renderFilesPage()
        expect(await screen.findByText('This looks like a binary file. It cannot be displayed.')).toBeVisible()
        expect(screen.queryByText('+binary')).not.toBeInTheDocument()
    })

    it('copies the absolute path for a git change row', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true,
        })

        renderFilesPage()

        fireEvent.contextMenu(screen.getByText('README.md').closest('button')!)
        fireEvent.click(screen.getByRole('menuitem', { name: 'Copy absolute path' }))

        await vi.waitFor(() => {
            expect(writeText).toHaveBeenCalledWith('/workspace/project/README.md')
        })
    })

    it('opens the menu on touch long-press and does not navigate on release', () => {
        vi.useFakeTimers()
        try {
            renderFilesPage()
            const row = screen.getByText('README.md').closest('button')!

            fireEvent.touchStart(row, { touches: [{ clientX: 120, clientY: 240 }] })
            act(() => {
                vi.advanceTimersByTime(600)
            })
            expect(screen.getByRole('menuitem', { name: 'Copy path' })).toBeInTheDocument()

            fireEvent.touchEnd(row, { changedTouches: [{ clientX: 120, clientY: 240 }] })
            expect(mocks.navigate).not.toHaveBeenCalled()
        } finally {
            vi.useRealTimers()
        }
    })
})

import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HappyChatProvider } from '@/components/AssistantChat/context'
import { GeneratedImageCard } from '@/components/AssistantChat/messages/ToolMessage'
import { I18nProvider } from '@/lib/i18n-context'
import type { ApiClient } from '@/api/client'
import type { HappyChatContextValue } from '@/components/AssistantChat/context'

function renderCard(options: {
    mimeType: string | null
    locale?: 'en' | 'zh-CN'
    mode?: 'compact' | 'detailed'
    getGeneratedImageBlob?: ReturnType<typeof vi.fn>
}) {
    if (options.locale) {
        localStorage.setItem('hapi-lang', options.locale)
    } else {
        localStorage.removeItem('hapi-lang')
    }

    const getGeneratedImageBlob = options.getGeneratedImageBlob ?? vi.fn(async () => new Blob(['x'], { type: options.mimeType ?? 'image/png' }))
    const api = { getGeneratedImageBlob } as unknown as ApiClient
    const value: HappyChatContextValue = {
        api,
        sessionId: 'session-1',
        metadata: null,
        terminalToolDisplayMode: options.mode ?? 'compact',
        showSessionSummaryInChat: false,
        disabled: false,
        onRefresh: () => {},
        hasMoreMessages: false,
        isSyncingTail: false,
        isLoadingMoreMessages: false,
        loadOlderMessagesPreservingScroll: async () => 'loaded',
    }

    const rendered = render(
        <I18nProvider>
            <HappyChatProvider value={value}>
                <GeneratedImageCard
                    block={{
                        kind: 'generated-image',
                        id: 'block-1',
                        localId: null,
                        createdAt: 1,
                        imageId: 'img-1',
                        fileName: 'clip.mp4',
                        mimeType: options.mimeType,
                    }}
                />
            </HappyChatProvider>
        </I18nProvider>
    )

    return { getGeneratedImageBlob, ...rendered }
}

describe('GeneratedImageCard media loading', () => {
    it('labels displayed images in English without implying AI generation', () => {
        renderCard({ mimeType: 'image/png', locale: 'en' })

        expect(screen.getByRole('button', { name: 'Displayed image: clip.mp4' })).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'Displayed image' })).toBeInTheDocument()
        expect(screen.getByText('clip.mp4')).toBeInTheDocument()
        expect(screen.queryByText(/Generated image/)).not.toBeInTheDocument()
    })

    it('expands the full image inline and collapses without a modal', async () => {
        renderCard({ mimeType: 'image/png', locale: 'en' })
        const toggle = screen.getByRole('button', { name: 'Displayed image: clip.mp4' })
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(toggle.closest('[data-tool-card]')).toBeInTheDocument()
        expect(screen.queryByRole('img')).toBeNull()
        fireEvent.click(toggle)
        const image = await screen.findByRole('img', { name: 'clip.mp4' })
        expect(image).toBeVisible()
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(image)
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.getByRole('link', { name: 'Download file' })).toHaveAttribute('download', 'clip.mp4')
        fireEvent.click(toggle)
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByRole('img')).toBeNull()
    })

    it('starts the image expanded in Detailed mode', async () => {
        renderCard({ mimeType: 'image/png', mode: 'detailed', locale: 'en' })
        expect(screen.getByRole('button', { name: 'Displayed image: clip.mp4' })).toHaveAttribute('aria-expanded', 'true')
        expect(await screen.findByRole('img', { name: 'clip.mp4' })).toBeVisible()
    })

    it('localizes the displayed image label in Chinese', () => {
        renderCard({ mimeType: 'image/png', locale: 'zh-CN' })

        expect(screen.getByRole('button', { name: '展示图片：clip.mp4' })).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: '展示图片' })).toBeInTheDocument()
        expect(screen.queryByText(/Generated image/)).not.toBeInTheDocument()
    })

    it.each([
        { mimeType: 'video/mp4', label: 'Displayed video', action: 'Load video' },
        { mimeType: 'audio/wav', label: 'Displayed audio', action: 'Load audio' },
        { mimeType: 'application/octet-stream', label: 'Displayed file', action: 'Prepare download' },
    ])('keeps $label collapsed and waits for explicit download', ({ mimeType, label, action }) => {
        const { getGeneratedImageBlob } = renderCard({ mimeType, locale: 'en' })
        const toggle = screen.getByRole('button', { name: `${label}: clip.mp4` })
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument()
        expect(getGeneratedImageBlob).not.toHaveBeenCalled()
        fireEvent.click(toggle)
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('button', { name: action })).toBeVisible()
        expect(getGeneratedImageBlob).not.toHaveBeenCalled()
    })

    it('fetches the blob after the user clicks Load video', async () => {
        const { getGeneratedImageBlob } = renderCard({ mimeType: 'video/mp4' })

        fireEvent.click(screen.getByRole('button', { name: 'Displayed video: clip.mp4' }))
        fireEvent.click(screen.getByRole('button', { name: 'Load video' }))

        await waitFor(() => {
            expect(getGeneratedImageBlob).toHaveBeenCalledWith('session-1', 'img-1', expect.any(AbortSignal))
        })
    })

    it('does not download collapsed images or show them as running', async () => {
        const { getGeneratedImageBlob } = renderCard({ mimeType: 'image/png' })

        expect(getGeneratedImageBlob).not.toHaveBeenCalled()
        expect(screen.queryByLabelText('Running')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Displayed image: clip.mp4' }))
        await screen.findByRole('img', { name: 'clip.mp4' })
        expect(getGeneratedImageBlob).toHaveBeenCalledTimes(1)
        fireEvent.click(screen.getByRole('button', { name: 'Displayed image: clip.mp4' }))
        fireEvent.click(screen.getByRole('button', { name: 'Displayed image: clip.mp4' }))
        expect(getGeneratedImageBlob).toHaveBeenCalledTimes(1)
    })

    it('stops an indefinitely stalled download and lets the user retry', async () => {
        vi.useFakeTimers()
        const getGeneratedImageBlob = vi.fn()
            .mockImplementationOnce(() => new Promise(() => {}))
            .mockResolvedValueOnce(new Blob(['image'], { type: 'image/png' }))
        const { unmount } = renderCard({ mimeType: 'image/png', mode: 'detailed', locale: 'en', getGeneratedImageBlob })
        try {
            const signal = getGeneratedImageBlob.mock.calls[0][2] as AbortSignal
            await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
            expect(signal.aborted).toBe(true)
            expect(screen.getByRole('status')).toHaveTextContent('The download timed out')
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })) })
            expect(getGeneratedImageBlob).toHaveBeenCalledTimes(2)
            expect(screen.getByRole('img', { name: 'clip.mp4' })).toBeVisible()
            expect(screen.queryByRole('status')).not.toBeInTheDocument()
        } finally {
            unmount()
            vi.useRealTimers()
        }
    })

    it('cancels abandoned downloads when the card unmounts', () => {
        const getGeneratedImageBlob = vi.fn<ApiClient['getGeneratedImageBlob']>(() => new Promise(() => {}))
        const { unmount } = renderCard({ mimeType: 'image/png', mode: 'detailed', getGeneratedImageBlob })
        const signal = getGeneratedImageBlob.mock.calls[0][2] as AbortSignal
        expect(signal.aborted).toBe(false)
        unmount()
        expect(signal.aborted).toBe(true)
    })

    it('shows a missing-image error with a retry control', async () => {
        renderCard({ mimeType: 'image/png', mode: 'detailed', locale: 'en',
            getGeneratedImageBlob: vi.fn().mockRejectedValue(new Error('HTTP 404')) })
        expect(await screen.findByRole('status')).toHaveTextContent('Displayed image is unavailable. HTTP 404')
        expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
    })

    it('loads audio on demand and renders controls', async () => {
        renderCard({ mimeType: 'audio/wav' })

        fireEvent.click(screen.getByRole('button', { name: 'Displayed audio: clip.mp4' }))
        fireEvent.click(screen.getByRole('button', { name: 'Load audio' }))

        await waitFor(() => {
            expect(document.querySelector('audio[controls]')).toBeInTheDocument()
        })
    })

    it('loads unknown files on demand and renders a download link', async () => {
        const { getGeneratedImageBlob } = renderCard({ mimeType: 'application/octet-stream' })

        const toggle = screen.getByRole('button', { name: 'Displayed file: clip.mp4' })
        fireEvent.click(toggle)
        const prepareButton = screen.getByRole('button', { name: 'Prepare download' })
        expect(prepareButton.closest('[data-hapi-generated-media-id]')).toHaveAttribute('data-hapi-generated-media-id', 'img-1')
        expect(prepareButton).toHaveAttribute('data-hapi-generated-media-download', 'true')
        fireEvent.click(prepareButton)

        await waitFor(() => {
            expect(screen.getByRole('link', { name: /Download clip\.mp4/ })).toHaveAttribute('download', 'clip.mp4')
        })
        expect(screen.getByRole('link', { name: /Download clip\.mp4/ }).closest('[data-hapi-generated-media-id]')).toHaveAttribute('data-hapi-generated-media-loaded', 'true')
        expect(screen.getByRole('link', { name: /Download clip\.mp4/ })).toHaveAttribute('data-hapi-generated-media-download', 'true')
        fireEvent.click(toggle)
        expect(screen.queryByRole('link', { name: /Download clip\.mp4/ })).not.toBeInTheDocument()
        fireEvent.click(toggle)
        expect(screen.getByRole('link', { name: /Download clip\.mp4/ })).toBeVisible()
        expect(getGeneratedImageBlob).toHaveBeenCalledTimes(1)
    })
})

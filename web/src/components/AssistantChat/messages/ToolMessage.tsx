import { useEffect, useRef, useState, useId, type CSSProperties } from 'react'
import type { ToolCallMessagePartProps } from '@assistant-ui/react'
import type { ChatBlock } from '@/chat/types'
import type { GeneratedImageBlock, ToolCallBlock } from '@/chat/types'
import type { ToolGroupBlock } from '@/chat/toolGroups'
import { isObject, safeStringify } from '@hapi/protocol'
import { isSubagentToolName } from '@/chat/subagentTool'
import { ToolGroupCard } from '@/components/ToolCard/ToolGroupCard'
import { getEventPresentation } from '@/chat/presentation'
import { CodeBlock } from '@/components/CodeBlock'
import { MarkdownRenderer } from '@/components/MarkdownRenderer'
import { MessageStatusIndicator } from '@/components/AssistantChat/messages/MessageStatusIndicator'
import { ToolCard, ToolStatusIcon, toolStatusColorClass } from '@/components/ToolCard/ToolCard'
import { ToolDisclosureIcon } from '@/components/ToolCard/ToolDisclosureIcon'
import { ToolCardLabel } from '@/components/ToolCard/ToolCardLabel'
import { CardHeader } from '@/components/ui/card'
import { useHappyChatContext } from '@/components/AssistantChat/context'
import { ChatCardDetails, useChatCardExpansion } from '@/components/AssistantChat/cardExpansion'
import { CliOutputBlock } from '@/components/CliOutputBlock'
import { UserBubbleContent, getUserBubbleClassName, shouldShowMessageStatus } from '@/components/AssistantChat/messages/user-bubble'
import { formatFileSize } from '@/lib/file-metadata'
import { FileIcon } from '@/components/FileIcon'
import { useTranslation } from '@/lib/use-translation'
import { cn } from '@/lib/utils'
import { inlineMediaLabelKey, isInlineAudioMimeType, isInlineImageMimeType, isInlineVideoMimeType } from '@/lib/generatedInlineMedia'

function isToolCallBlock(value: unknown): value is ToolCallBlock {
    if (!isObject(value)) return false
    if (value.kind !== 'tool-call') return false
    if (typeof value.id !== 'string') return false
    if (value.localId !== null && typeof value.localId !== 'string') return false
    if (typeof value.createdAt !== 'number') return false
    if (!Array.isArray(value.children)) return false
    if (!isObject(value.tool)) return false
    if (typeof value.tool.name !== 'string') return false
    if (!('input' in value.tool)) return false
    if (value.tool.description !== null && typeof value.tool.description !== 'string') return false
    if (value.tool.state !== 'pending' && value.tool.state !== 'running' && value.tool.state !== 'completed' && value.tool.state !== 'error') return false
    return true
}

function isToolGroupBlock(value: unknown): value is ToolGroupBlock {
    if (!isObject(value)) return false
    if (value.kind !== 'tool-group') return false
    if (typeof value.id !== 'string') return false
    if (!Array.isArray(value.tools)) return false
    return true
}

function isGeneratedImageBlock(value: unknown): value is GeneratedImageBlock {
    if (!isObject(value)) return false
    if (value.kind !== 'generated-image') return false
    if (typeof value.id !== 'string') return false
    if (typeof value.imageId !== 'string') return false
    if (typeof value.fileName !== 'string') return false
    if (value.mimeType !== null && typeof value.mimeType !== 'string') return false
    return true
}

const MIN_INLINE_IMAGE_DIMENSION = 64

/** Scale tiny icons up for readability without exploding skinny/tall images. */
export function computeTinyImageScale(width: number, height: number): number {
    const maxDim = Math.max(width, height)
    if (width <= 0 || height <= 0 || maxDim >= MIN_INLINE_IMAGE_DIMENSION) {
        return 1
    }
    return Math.min(MIN_INLINE_IMAGE_DIMENSION / maxDim, 16)
}

/** Exported for generated-media fetch and renderer tests. */
export function GeneratedImageCard(props: { block: GeneratedImageBlock }) {
    const ctx = useHappyChatContext()
    const { t } = useTranslation()
    const contentId = useId()
    const [expanded, setExpanded] = useChatCardExpansion(`media:${props.block.id}`,
        ctx.terminalToolDisplayMode === 'detailed')
    const [objectUrl, setObjectUrl] = useState<string | null>(null)
    const [fileSize, setFileSize] = useState<number | undefined>(undefined)
    const [error, setError] = useState<string | null>(null)
    const [imageStyle, setImageStyle] = useState<CSSProperties | undefined>(undefined)
    const [loadMedia, setLoadMedia] = useState(false)
    const [retryAttempt, setRetryAttempt] = useState(0)
    const objectUrlRef = useRef<string | null>(null)
    const isVideo = isInlineVideoMimeType(props.block.mimeType)
    const isAudio = isInlineAudioMimeType(props.block.mimeType)
    const isImage = isInlineImageMimeType(props.block.mimeType)
    const isFile = !isVideo && !isAudio && !isImage
    const mediaLabel = t(inlineMediaLabelKey(props.block.mimeType))
    const mediaHeader = t('media.displayed.header', { label: mediaLabel, fileName: props.block.fileName })
    const mediaState = error ? 'error' : objectUrl ? 'completed' : 'running'

    // Collapsed history can contain dozens of images. Fetch only opened cards;
    // keep an accepted download when the user collapses its card again.
    const shouldFetch = loadMedia
    useEffect(() => {
        if (isImage && expanded) setLoadMedia(true)
    }, [isImage, expanded])

    useEffect(() => {
        return () => {
            if (objectUrlRef.current) {
                URL.revokeObjectURL(objectUrlRef.current)
                objectUrlRef.current = null
            }
        }
    }, [])

    useEffect(() => {
        if (!shouldFetch) {
            return
        }

        let disposed = false
        let timedOut = false
        const controller = new AbortController()
        const timeout = window.setTimeout(() => {
            timedOut = true
            setError(t('media.displayed.timeout'))
            controller.abort()
        }, 60_000)

        if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current)
            objectUrlRef.current = null
        }
        setObjectUrl(null)
        setFileSize(undefined)
        setImageStyle(undefined)
        setError(null)

        void ctx.api.getGeneratedImageBlob(ctx.sessionId, props.block.imageId, controller.signal)
            .then((blob) => {
                if (disposed || timedOut) return
                const nextObjectUrl = URL.createObjectURL(blob)
                if (objectUrlRef.current) {
                    URL.revokeObjectURL(objectUrlRef.current)
                }
                objectUrlRef.current = nextObjectUrl
                setObjectUrl(nextObjectUrl)
                setFileSize(blob.size)
                if (isImage) {
                    setImageStyle(undefined)
                    const probe = new Image()
                    probe.onload = () => {
                        if (disposed) return
                        const scale = computeTinyImageScale(probe.naturalWidth, probe.naturalHeight)
                        setImageStyle(scale === 1 ? undefined : { transform: `scale(${scale})` })
                    }
                    probe.src = nextObjectUrl
                }
            })
            .catch((err: unknown) => {
                if (disposed || timedOut) return
                setError(err instanceof Error ? err.message : 'Failed to load inline media')
            })
            .finally(() => window.clearTimeout(timeout))

        return () => {
            disposed = true
            window.clearTimeout(timeout)
            controller.abort()
        }
    }, [ctx.api, ctx.sessionId, props.block.imageId, isImage, shouldFetch, retryAttempt, t])

    return (
        <div
            data-tool-card
            className="min-w-0 overflow-hidden rounded-lg border border-[var(--app-border)] bg-[color-mix(in_srgb,var(--app-tool-card-bg)_20%,var(--app-bg))]"
            data-hapi-generated-media-id={props.block.imageId}
            data-hapi-generated-media-file-name={props.block.fileName}
            data-hapi-generated-media-loaded={isFile && objectUrl ? 'true' : undefined}
        >
            <CardHeader className="space-y-0 px-3 py-2">
                <button type="button" aria-label={mediaHeader} aria-expanded={expanded} aria-controls={contentId}
                    onClick={() => setExpanded(value => !value)}
                    className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]">
                    <div className="flex items-center gap-2.5">
                        <span className={cn('flex h-5 w-3 shrink-0 items-center justify-center', shouldFetch ? toolStatusColorClass(mediaState) : 'text-[var(--app-hint)]')}
                            aria-label={!shouldFetch || mediaState === 'completed' ? undefined : t(`toolGroup.rowStatus.${mediaState}`)}>
                            {shouldFetch ? <ToolStatusIcon state={mediaState} /> : <FileIcon fileName={props.block.fileName} size={14} />}
                        </span>
                        <ToolCardLabel title={mediaLabel} subtitle={expanded && isImage ? null : props.block.fileName} />
                        {fileSize !== undefined ? <span className="inline-flex h-5 shrink-0 items-center text-xs tabular-nums text-[var(--app-hint)]">{formatFileSize(fileSize)}</span> : null}
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[var(--app-hint)]"><ToolDisclosureIcon open={expanded} /></span>
                    </div>
                </button>
            </CardHeader>
            <div id={contentId} hidden={!expanded}
                className="border-t border-[var(--app-border)] bg-[color-mix(in_srgb,var(--app-subtle-bg)_45%,transparent)] px-3 py-2">
            {objectUrl ? (
                isVideo ? (
                    <div className="flex min-h-32 min-w-[12rem] items-center justify-center rounded-xl bg-[var(--app-subtle-bg)]">
                        <video
                            src={objectUrl}
                            controls
                            playsInline
                            className="max-h-[min(28rem,60vh)] max-w-full rounded-xl"
                        />
                    </div>
                ) : isAudio ? (
                    <audio
                        src={objectUrl}
                        controls
                        preload="metadata"
                        className="w-full min-w-[12rem]"
                    />
                ) : isFile ? (
                    <a
                        href={objectUrl}
                        download={props.block.fileName}
                        data-hapi-generated-media-download="true"
                        className="flex items-center gap-2 rounded-md border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-3 py-2 text-sm font-medium text-[var(--app-fg)]"
                    >
                        <FileIcon fileName={props.block.fileName} size={18} />
                        <span className="min-w-0 truncate">Download {props.block.fileName}</span>
                    </a>
                ) : (
                    <div className="min-w-0">
                        <div className="mb-2 flex items-start gap-2 text-[var(--app-hint)]">
                            <span className="min-w-0 flex-1 truncate font-mono text-xs leading-5" title={props.block.fileName}>{props.block.fileName}</span>
                            <a href={objectUrl} download={props.block.fileName}
                                data-hapi-generated-media-download="true" title={t('file.page.download')} aria-label={t('file.page.download')}
                                className="shrink-0 rounded p-1 hover:text-[var(--app-fg)] focus-visible:ring-2 focus-visible:ring-[var(--app-link)]">
                                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                    <path d="M8 2v8m-3-3 3 3 3-3M3 11v3h10v-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                            </a>
                        </div>
                        <div className="flex min-h-16 items-center justify-center overflow-hidden">
                            <img src={objectUrl} alt={props.block.fileName}
                                className="block h-auto max-w-full rounded object-contain"
                                style={imageStyle} />
                        </div>
                    </div>
                )
            ) : error ? (
                <div className="space-y-2 text-sm text-[var(--app-hint)]">
                    <div role="status">{t('media.displayed.unavailable', { label: mediaLabel, error })}</div>
                    <button type="button" onClick={() => setRetryAttempt(value => value + 1)}
                        className="rounded border border-[var(--app-border)] px-3 py-1 text-[var(--app-fg)] hover:bg-[var(--app-subtle-bg)]">
                        {t('button.retry')}
                    </button>
                </div>
            ) : !isImage && !loadMedia ? (
                <button
                    type="button"
                    onClick={() => setLoadMedia(true)}
                    data-hapi-generated-media-download={isFile ? 'true' : undefined}
                    className="inline-flex items-center justify-center rounded-md border border-[var(--app-border)] bg-[var(--app-subtle-bg)] px-3 py-2 text-sm font-medium text-[var(--app-fg)]"
                >
                    {isVideo ? 'Load video' : isAudio ? 'Load audio' : 'Prepare download'}
                </button>
            ) : (
                <div className={cn('max-w-full animate-pulse rounded-md bg-[var(--app-subtle-bg)]', isFile ? 'h-10 w-full' : 'h-48 w-72')} />
            )}
            </div>
        </div>
    )
}

function isPendingPermissionBlock(block: ChatBlock): boolean {
    return block.kind === 'tool-call' && block.tool.permission?.status === 'pending'
}

function splitTaskChildren(block: ToolCallBlock): { pending: ChatBlock[]; rest: ChatBlock[] } {
    const pending: ChatBlock[] = []
    const rest: ChatBlock[] = []

    for (const child of block.children) {
        if (isPendingPermissionBlock(child)) {
            pending.push(child)
        } else {
            rest.push(child)
        }
    }

    return { pending, rest }
}

function HappyNestedBlockList(props: {
    blocks: ChatBlock[]
}) {
    const ctx = useHappyChatContext()

    return (
        <div className="flex flex-col gap-3">
            {props.blocks.map((block) => {
                if (block.kind === 'user-text') {
                    const status = block.status
                    const canRetry = status === 'failed' && typeof block.localId === 'string' && Boolean(ctx.onRetryMessage)
                    const onRetry = canRetry ? () => ctx.onRetryMessage!(block.localId!) : undefined
                    const showStatus = shouldShowMessageStatus(status)

                    return (
                        <div key={`user:${block.id}`} className={getUserBubbleClassName(status)}>
                            <div className="flex items-start gap-2">
                                <div className="min-w-0 flex-1">
                                    <UserBubbleContent text={block.text} />
                                </div>
                                {showStatus ? (
                                    <div className="happy-message-actions-first-line shrink-0">
                                        <MessageStatusIndicator status={status} onRetry={onRetry} />
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    )
                }

                if (block.kind === 'agent-text') {
                    return (
                        <div key={`agent:${block.id}`} className="px-1">
                            <MarkdownRenderer content={block.text} />
                        </div>
                    )
                }

                if (block.kind === 'cli-output') {
                    const alignClass = block.source === 'user' ? 'ml-auto w-full max-w-[92%]' : ''
                    return (
                        <div key={`cli:${block.id}`} className="px-1 min-w-0 max-w-full overflow-x-hidden">
                            <div className={alignClass}>
                                <CliOutputBlock text={block.text} />
                            </div>
                        </div>
                    )
                }

                if (block.kind === 'generated-image') {
                    return (
                        <div key={`generated-image:${block.id}`} className="px-1">
                            <GeneratedImageCard block={block} />
                        </div>
                    )
                }

                if (block.kind === 'agent-event') {
                    const presentation = getEventPresentation(block.event)
                    return (
                        <div key={`event:${block.id}`} className="py-1">
                            <div className="mx-auto w-fit max-w-[92%] px-2 text-center text-xs text-[var(--app-hint)] opacity-80">
                                <span className="inline-flex items-center gap-1">
                                    {presentation.icon ? <span aria-hidden="true">{presentation.icon}</span> : null}
                                    <span>{presentation.text}</span>
                                </span>
                            </div>
                        </div>
                    )
                }

                if (block.kind === 'tool-call') {
                    const isTask = isSubagentToolName(block.tool.name)
                    const hideChildren = block.tool.name === 'CodexAgent'
                    const taskChildren = isTask ? splitTaskChildren(block) : null

                    return (
                        <div key={`tool:${block.id}`} data-hapi-share-exclude="true" className="py-1">
                            <ToolCard
                                api={ctx.api}
                                sessionId={ctx.sessionId}
                                metadata={ctx.metadata}
                                terminalToolDisplayMode={ctx.terminalToolDisplayMode}
                                disabled={ctx.disabled}
                                onDone={ctx.onRefresh}
                                block={block}
                            />
                            {!hideChildren && block.children.length > 0 ? (
                                isTask ? (
                                    <>
                                        {taskChildren && taskChildren.pending.length > 0 ? (
                                            <div className="mt-2 pl-3">
                                                <HappyNestedBlockList blocks={taskChildren.pending} />
                                            </div>
                                        ) : null}
                                        {taskChildren && taskChildren.rest.length > 0 ? (
                                            <ChatCardDetails id={`task:${block.id}`} title={`Task details (${taskChildren.rest.length})`}
                                                className="mt-2" summaryClassName="cursor-pointer text-xs text-[var(--app-hint)]">
                                                <div className="mt-2 pl-3">
                                                    <HappyNestedBlockList blocks={taskChildren.rest} />
                                                </div>
                                            </ChatCardDetails>
                                        ) : null}
                                    </>
                                ) : (
                                    <div className="mt-2 pl-3">
                                        <HappyNestedBlockList blocks={block.children} />
                                    </div>
                                )
                            ) : null}
                        </div>
                    )
                }

                return null
            })}
        </div>
    )
}

export function HappyToolMessage(props: ToolCallMessagePartProps) {
    const ctx = useHappyChatContext()
    const artifact = props.artifact

    if (isToolGroupBlock(artifact)) {
        return (
            <div data-hapi-share-exclude="true" className="py-1 min-w-0 max-w-full overflow-x-hidden">
                <ToolGroupCard
                    block={artifact}
                    metadata={ctx.metadata}
                />
            </div>
        )
    }

    if (isGeneratedImageBlock(artifact)) {
        return (
            <div className="py-1 min-w-0 max-w-full overflow-x-hidden">
                <GeneratedImageCard block={artifact} />
            </div>
        )
    }

    if (!isToolCallBlock(artifact)) {
        const argsText = typeof props.argsText === 'string' ? props.argsText.trim() : ''
        const hasArgsText = argsText.length > 0
        const hasResult = props.result !== undefined
        const resultText = hasResult ? safeStringify(props.result) : ''

        return (
            <div data-hapi-share-exclude="true" className="py-1 min-w-0 max-w-full overflow-x-hidden">
                <div className="overflow-hidden rounded-[20px] bg-[var(--app-tool-card-bg)] p-3 shadow-none">
                    <div className="flex items-center gap-2 text-xs">
                        <div className="font-mono text-[var(--app-tool-card-accent)]">
                            Tool: {props.toolName}
                        </div>
                        {props.isError ? (
                            <span className="text-red-500">Error</span>
                        ) : null}
                        {props.status.type === 'running' && !hasResult ? (
                            <span className="text-[var(--app-hint)]">Running…</span>
                        ) : null}
                    </div>

                    {hasArgsText ? (
                        <div className="mt-2">
                            <CodeBlock code={argsText} language="json" title="Input" />
                        </div>
                    ) : null}

                    {hasResult ? (
                        <div className="mt-2">
                            <CodeBlock code={resultText} language={typeof props.result === 'string' ? 'text' : 'json'} title="Output" />
                        </div>
                    ) : null}
                </div>
            </div>
        )
    }

    const block = artifact
    const isTask = isSubagentToolName(block.tool.name)
    const hideChildren = block.tool.name === 'CodexAgent'
    const taskChildren = isTask ? splitTaskChildren(block) : null

    return (
        <div data-hapi-share-exclude="true" className="py-1 min-w-0 max-w-full overflow-x-hidden">
            <ToolCard
                api={ctx.api}
                sessionId={ctx.sessionId}
                metadata={ctx.metadata}
                terminalToolDisplayMode={ctx.terminalToolDisplayMode}
                disabled={ctx.disabled}
                onDone={ctx.onRefresh}
                block={block}
            />
            {!hideChildren && block.children.length > 0 ? (
                isTask ? (
                    <>
                        {taskChildren && taskChildren.pending.length > 0 ? (
                            <div className="mt-2 pl-3">
                                <HappyNestedBlockList blocks={taskChildren.pending} />
                            </div>
                        ) : null}
                        {taskChildren && taskChildren.rest.length > 0 ? (
                            <ChatCardDetails id={`task:${block.id}`} title={`Task details (${taskChildren.rest.length})`}
                                className="mt-2" summaryClassName="cursor-pointer text-xs text-[var(--app-hint)]">
                                <div className="mt-2 pl-3">
                                    <HappyNestedBlockList blocks={taskChildren.rest} />
                                </div>
                            </ChatCardDetails>
                        ) : null}
                    </>
                ) : (
                    <div className="mt-2 pl-3">
                        <HappyNestedBlockList blocks={block.children} />
                    </div>
                )
            ) : null}
        </div>
    )
}

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ApiClient } from '@/api/client'
import type { GitFileStatus, GitStatusFiles } from '@/types/api'
import { ExpandableErrorMessage } from '@/components/ExpandableErrorMessage'
import { FileIcon } from '@/components/FileIcon'
import { LoadingState } from '@/components/LoadingState'
import { WrapIcon } from '@/components/icons'
import { UnifiedDiff } from '@/components/SessionFiles/UnifiedDiff'
import type { AnchoredMenuPoint } from '@/hooks/useAnchoredMenu'
import { useCodeWrap } from '@/hooks/useCodeWrap'
import { useFileMenuTrigger } from '@/hooks/useFileMenuTrigger'
import { formatDiffError, formatReadFileError } from '@/lib/files-i18n'
import { queryKeys } from '@/lib/query-keys'
import { useTranslation } from '@/lib/use-translation'
import { decodeBase64 } from '@/lib/utils'

const statusBadges: Record<GitFileStatus['status'], { label: string; color: string }> = {
    added: { label: 'A', color: 'var(--app-git-staged-color)' },
    deleted: { label: 'D', color: 'var(--app-git-deleted-color)' },
    renamed: { label: 'R', color: 'var(--app-git-renamed-color)' },
    untracked: { label: '?', color: 'var(--app-git-untracked-color)' },
    conflicted: { label: 'U', color: 'var(--app-git-deleted-color)' },
    modified: { label: 'M', color: 'var(--app-git-unstaged-color)' },
}

function newFilePatch(content: string): string {
    if (!content) return ''
    const lines = content.split('\n')
    const endsWithNewline = lines.at(-1) === ''
    if (endsWithNewline) lines.pop()
    return [
        `@@ -0,0 +1,${lines.length} @@`,
        ...lines.map((line) => `+${line}`),
        ...(!endsWithNewline ? ['\\ No newline at end of file'] : []),
    ].join('\n')
}

function GitFileDiff(props: {
    api: ApiClient | null
    sessionId: string
    file: GitFileStatus
    wrap: boolean
}) {
    const { api, sessionId, file } = props
    const { t } = useTranslation()
    const untracked = file.status === 'untracked'
    const diffQuery = useQuery({
        queryKey: queryKeys.gitFileDiff(sessionId, file.fullPath, file.isStaged),
        queryFn: () => api!.getGitDiffFile(sessionId, file.fullPath, file.isStaged),
        enabled: Boolean(api) && !untracked,
    })
    const fileQuery = useQuery({
        queryKey: queryKeys.sessionFile(sessionId, file.fullPath),
        queryFn: () => api!.readSessionFile(sessionId, file.fullPath),
        enabled: Boolean(api) && untracked,
    })
    const content = useMemo(() => {
        if (!untracked) return { diff: diffQuery.data?.stdout ?? '', binary: false }
        const decoded = decodeBase64(fileQuery.data?.content ?? '')
        const binary = !decoded.ok || decoded.text.includes('\0')
        return { diff: binary ? '' : newFilePatch(decoded.text), binary }
    }, [untracked, diffQuery.data?.stdout, fileQuery.data?.content])
    const query = untracked ? fileQuery : diffQuery
    const resultError = untracked
        ? fileQuery.data?.error
        : diffQuery.data?.error || diffQuery.data?.stderr
    const error = query.isError || query.data?.success === false
        ? (untracked ? formatReadFileError : formatDiffError)(
            query.error instanceof Error ? query.error.message : resultError,
            t,
        )
        : null

    if (error) {
        return (
            <div className="space-y-2 p-3 text-xs text-[var(--app-hint)]">
                <ExpandableErrorMessage
                    message={error}
                    expandLabel={t('files.changes.expandError')}
                    collapseLabel={t('files.changes.collapseError')}
                />
                <button type="button" className="text-[var(--app-link)] hover:underline" onClick={() => void query.refetch()}>
                    {t('button.retry')}
                </button>
            </div>
        )
    }
    if (query.isPending) return <LoadingState label={t('loading.file')} className="p-3 text-xs" />
    if (content.binary) return <div className="p-3 text-xs text-[var(--app-hint)]">{t('file.page.binary')}</div>
    if (!content.diff) return <div className="p-3 text-xs text-[var(--app-hint)]">{t(untracked ? 'file.page.empty' : 'file.page.noChanges')}</div>
    return <UnifiedDiff diff={content.diff} wrap={props.wrap} />
}

function GitFileCard(props: {
    api: ApiClient | null
    sessionId: string
    file: GitFileStatus
    expanded: boolean
    wrap: boolean
    onToggle: () => void
    onOpen: () => void
    onOpenMenu: (point: AnchoredMenuPoint) => void
}) {
    const { file } = props
    const { t } = useTranslation()
    const contentId = useId()
    const cardRef = useRef<HTMLDivElement>(null)
    const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
    const badge = statusBadges[file.status]
    const rowHandlers = useFileMenuTrigger({ onOpen: props.onToggle, onOpenMenu: props.onOpenMenu })

    useEffect(() => {
        if (visible || !props.expanded || !cardRef.current) return
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setVisible(true)
                observer.disconnect()
            }
        }, { rootMargin: '400px' })
        observer.observe(cardRef.current)
        return () => observer.disconnect()
    }, [props.expanded, visible])

    return (
        <div ref={cardRef} className="min-w-0 overflow-hidden rounded-md border border-[var(--app-border)]">
            <div className="flex items-center bg-[var(--app-subtle-bg)]">
                <button
                    type="button"
                    {...rowHandlers}
                    aria-expanded={props.expanded}
                    aria-controls={contentId}
                    aria-label={file.fullPath}
                    className="flex min-w-0 flex-1 items-center gap-2 px-3 py-3 text-left hover:bg-[var(--app-code-header-bg)] focus-visible:outline-offset-[-2px]"
                >
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`shrink-0 transition-transform ${props.expanded ? 'rotate-90' : ''}`}>
                        <path d="m9 5 7 7-7 7" />
                    </svg>
                    <span className="shrink-0"><FileIcon fileName={file.fileName} size={18} /></span>
                    <span className="min-w-0 flex-1 break-all font-mono text-xs">
                        {file.oldPath && file.oldPath !== file.fullPath ? <span className="text-[var(--app-hint)]">{file.oldPath} → </span> : null}
                        {file.fullPath}
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center justify-end gap-2 text-[11px] font-mono">
                        {file.linesAdded > 0 ? <span className="text-[var(--app-diff-added-text)]">+{file.linesAdded}</span> : null}
                        {file.linesRemoved > 0 ? <span className="text-[var(--app-diff-removed-text)]">-{file.linesRemoved}</span> : null}
                        <span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold" style={{ color: badge.color, borderColor: badge.color }}>{badge.label}</span>
                    </span>
                </button>
                <button type="button" onClick={props.onOpen} className="mr-2 shrink-0 rounded px-2 py-2 text-xs text-[var(--app-link)] hover:bg-[var(--app-bg)]" aria-label={t('files.changes.viewFileLabel', { path: file.fullPath })}>
                    {t('files.changes.viewFile')}
                </button>
            </div>
            <div id={contentId} hidden={!props.expanded} className="border-t border-[var(--app-border)]">
                {props.expanded ? (
                    visible
                        ? <GitFileDiff api={props.api} sessionId={props.sessionId} file={file} wrap={props.wrap} />
                        : <LoadingState label={t('loading.file')} className="p-3 text-xs" />
                ) : null}
            </div>
        </div>
    )
}

export function GitChanges(props: {
    api: ApiClient | null
    sessionId: string
    status: GitStatusFiles
    onOpenFile: (path: string) => void
    onOpenMenu: (path: string, point: AnchoredMenuPoint) => void
}) {
    const { t } = useTranslation()
    const { codeWrap, setCodeWrap } = useCodeWrap()
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
    const fileKey = (file: GitFileStatus) => `${file.isStaged}:${file.fullPath}`
    const files = [...props.status.stagedFiles, ...props.status.unstagedFiles]
    if (!files.length) return null

    return (
        <div className="space-y-4 p-3">
            {([true, false] as const).map((staged) => {
                const group = staged ? props.status.stagedFiles : props.status.unstagedFiles
                if (!group.length) return null
                return (
                    <section key={String(staged)} className="space-y-3" aria-label={t(staged ? 'files.changes.section.staged' : 'files.changes.section.unstaged', { n: group.length })}>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <h2 className={`text-xs font-semibold ${staged ? 'text-[var(--app-git-staged-color)]' : 'text-[var(--app-git-unstaged-color)]'}`}>
                                {t(staged ? 'files.changes.section.staged' : 'files.changes.section.unstaged', { n: group.length })}
                            </h2>
                            {staged === (props.status.stagedFiles.length > 0) ? (
                                <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-[var(--app-link)]">
                                    <button type="button" className="py-1 hover:underline disabled:opacity-40" disabled={files.every((file) => !collapsed.has(fileKey(file)))} onClick={() => setCollapsed(new Set())}>
                                        {t('files.changes.expandAll')}
                                    </button>
                                    <button type="button" className="py-1 hover:underline disabled:opacity-40" disabled={files.every((file) => collapsed.has(fileKey(file)))} onClick={() => setCollapsed(new Set(files.map(fileKey)))}>
                                        {t('files.changes.collapseAll')}
                                    </button>
                                    <button type="button" className="rounded p-1 hover:bg-[var(--app-subtle-bg)]" aria-pressed={codeWrap} aria-label={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')} title={t(codeWrap ? 'code.wrap.disable' : 'code.wrap.enable')} onClick={() => setCodeWrap(!codeWrap)}>
                                        <WrapIcon className="h-4 w-4" />
                                    </button>
                                </div>
                            ) : null}
                        </div>
                        {group.map((file) => (
                            <GitFileCard
                                key={fileKey(file)}
                                api={props.api}
                                sessionId={props.sessionId}
                                file={file}
                                expanded={!collapsed.has(fileKey(file))}
                                wrap={codeWrap}
                                onToggle={() => setCollapsed((previous) => {
                                    const next = new Set(previous)
                                    if (next.has(fileKey(file))) next.delete(fileKey(file))
                                    else next.add(fileKey(file))
                                    return next
                                })}
                                onOpen={() => props.onOpenFile(file.fullPath)}
                                onOpenMenu={(point) => props.onOpenMenu(file.fullPath, point)}
                            />
                        ))}
                    </section>
                )
            })}
        </div>
    )
}

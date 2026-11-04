// Shared frame and control geometry for large image and terminal previews.
export const PREVIEW_DIALOG_CLASS_NAME = 'flex h-[calc(var(--app-viewport-height,100dvh)-24px)] w-[calc(100vw-24px)] max-w-[1440px] flex-col overflow-hidden p-3 sm:p-5'
export const PREVIEW_HEADER_CLASS_NAME = 'min-h-8 shrink-0 justify-center text-left'
export const PREVIEW_CLOSE_BUTTON_CLASS_NAME = 'right-3 top-3 sm:right-5 sm:top-5'
export const PREVIEW_TOOL_BUTTON_CLASS_NAME = 'flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md bg-[var(--app-subtle-bg)] px-2 text-sm text-[var(--app-fg)] transition-colors hover:bg-[var(--app-secondary-bg)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]'

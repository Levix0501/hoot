import {
  ArrowLeft02Icon,
  ArrowRight02Icon,
  Cancel01Icon,
  InternetIcon,
  Refresh01Icon,
  SquareMousePointerIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { shownAddress, typedAddress } from '../../../shared/browser'
import { BrowserMessage } from '../../../shared/browser-page'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { pastedFilePath } from '../../lib/pasted-file'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import {
  browserTabOf,
  focusBrowserTab,
  slotSizes,
  useBrowserStore,
  webviewOf,
  type BrowserTab,
} from '../../store/browser-store'
import { Icon } from '../icon'
import { cardCorners } from '../main-card'
import { Button } from '../ui/button'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from '../ui/empty'
import { ExtensionsMenu } from './extensions-menu'
import { SendNotesButton } from './send-notes-button'

/** The name of the anchor a browser tab's page is placed over (see `BrowserLayer`). */
export function pageAnchor(id: string): string {
  return `--browser-page-${id}`
}

/**
 * A browser tab's address: what it shows of the page's, which it selects as
 * it takes the keyboard focus, and goes to what is typed in it on Enter: a
 * web address (see `typedAddress`), or a file on this computer (see
 * `HootApi.typedFileAddress`), which is pasted by its path when it was copied
 * in Finder or File Explorer; Escape gives the page the focus back as it was.
 * That of a blank tab takes the focus as the tab shows, and keeps it on
 * Escape.
 */
function AddressBar({ tab }: { tab: BrowserTab }) {
  const t = useMessages()
  const ref = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const navigate = useBrowserStore((state) => state.navigate)
  const { id } = tab
  const blank = tab.src === null

  useEffect(() => {
    const { currentPage } = useAppStore.getState()
    if (blank && currentPage?.kind === 'browser' && currentPage.id === id) {
      ref.current?.focus({ preventScroll: true })
    }
  }, [blank, id])

  const leave = () => {
    setTyped(null)
    focusBrowserTab(id)
  }
  const goTo = async (text: string) => {
    const url = typedAddress(text) ?? (await api.typedFileAddress(text))
    if (url === null) return
    navigate(id, url)
    leave()
  }
  return (
    <input
      ref={ref}
      value={typed ?? tab.url}
      spellCheck={false}
      autoComplete="off"
      aria-label={t.browser.address}
      className="mx-1.5 h-7 min-w-0 flex-1 rounded-lg bg-muted px-2.5 text-[0.8125rem] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      onFocus={(event) => {
        setTyped(tab.url)
        event.currentTarget.select()
      }}
      onBlur={() => setTyped(null)}
      onChange={(event) => setTyped(event.target.value)}
      onPaste={(event) => {
        const file = pastedFilePath(event)
        if (file === '') return
        event.preventDefault()
        setTyped(file)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          leave()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          void goTo(typed ?? '')
        }
      }}
      data-browser-address={id}
      data-testid="browser-address"
    />
  )
}

/**
 * The row above a browser tab's page: back, forward, and reload, which stops
 * the page while it loads; its address; the button that turns picking
 * elements to note on and off; once notes are pinned, Send, with how many,
 * which sends them to the session picked from its menu; and the extensions.
 */
function BrowserToolbar({ tab }: { tab: BrowserTab }) {
  const t = useMessages()
  const update = useBrowserStore((state) => state.update)
  const webview = () => webviewOf(tab.id)
  const toggleAnnotating = () => {
    const on = !tab.annotating
    update(tab.id, { annotating: on })
    const page = webview()
    void page?.send(BrowserMessage.annotate, on).catch(() => undefined)
    page?.focus()
  }
  return (
    <div
      className="flex h-10 shrink-0 items-center gap-0.5 border-b px-2"
      data-testid="browser-toolbar"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t.window.back}
        disabled={!tab.canGoBack}
        onClick={() => webview()?.goBack()}
        data-testid="browser-back"
      >
        <Icon icon={ArrowLeft02Icon} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t.window.forward}
        disabled={!tab.canGoForward}
        onClick={() => webview()?.goForward()}
        data-testid="browser-forward"
      >
        <Icon icon={ArrowRight02Icon} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={tab.loading ? t.browser.stop : t.browser.reload}
        disabled={tab.src === null}
        onClick={() => (tab.loading ? webview()?.stop() : webview()?.reload())}
        data-testid="browser-reload"
      >
        <Icon icon={tab.loading ? Cancel01Icon : Refresh01Icon} />
      </Button>
      <AddressBar tab={tab} />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t.browser.annotate}
        aria-pressed={tab.annotating}
        disabled={tab.src === null || tab.failure !== null}
        className={cn(
          tab.annotating && [
            'bg-blue-500/12 hover:bg-blue-500/18 dark:hover:bg-blue-500/18',
            TEXT_COLORS.blue,
          ],
        )}
        onClick={toggleAnnotating}
        data-testid="browser-annotate"
      >
        <Icon icon={SquareMousePointerIcon} />
      </Button>
      {tab.notes.length > 0 && <SendNotesButton tab={tab} />}
      {/* It closes as the pane shows another tab. */}
      <ExtensionsMenu key={tab.id} tab={tab} />
    </div>
  )
}

/**
 * Where a browser tab's page shows in its pane: the page lies over it (see
 * `BrowserLayer`), at its place and of its size; and while the page could
 * not be shown, why, with a button that tries again.
 */
function PageSlot({ tab }: { tab: BrowserTab }) {
  const t = useMessages()
  const ref = useRef<HTMLDivElement>(null)
  const setShown = useBrowserStore((state) => state.setShown)
  const update = useBrowserStore((state) => state.update)
  const { id } = tab

  useLayoutEffect(() => {
    const slot = ref.current
    if (slot === null) return
    const keep = () => {
      const { width, height } = slot.getBoundingClientRect()
      if (width > 0 && height > 0) slotSizes.set(id, { width, height })
      const corners = cardCorners(slot)
      const before = browserTabOf(id)?.corners
      if (corners.left !== before?.left || corners.right !== before.right) update(id, { corners })
    }
    keep()
    setShown(id, true)
    const observer = new ResizeObserver(keep)
    observer.observe(slot)
    return () => {
      observer.disconnect()
      setShown(id, false)
    }
  }, [id, setShown, update])

  return (
    <div
      ref={ref}
      className="relative flex min-h-0 flex-1 flex-col"
      style={{ anchorName: pageAnchor(id) } as CSSProperties}
      data-testid="browser-page"
      data-browser-id={id}
    >
      {tab.failure !== null && (
        <Empty data-testid="browser-failure">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={InternetIcon} />
            </EmptyMedia>
            <EmptyTitle>{shownAddress(tab.url)}</EmptyTitle>
            <EmptyDescription>{tab.failure}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => webviewOf(id)?.reload()}>
              <Icon icon={Refresh01Icon} />
              {t.browser.reload}
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}

/** What a pane shows of a browser tab: its toolbar, and its page under it. */
export function BrowserBody({ id }: { id: string }) {
  const tab = useBrowserStore((state) => state.tabs.find((candidate) => candidate.id === id))
  if (tab === undefined) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="browser" data-browser-id={id}>
      <BrowserToolbar tab={tab} />
      <PageSlot tab={tab} />
    </div>
  )
}

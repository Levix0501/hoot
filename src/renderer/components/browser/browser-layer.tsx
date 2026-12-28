import { memo, useEffect, useRef, type CSSProperties } from 'react'
import {
  BROWSER_PARTITION,
  isMissingFile,
  pageTitle,
  withFileAddresses,
} from '../../../shared/browser'
import { BrowserMessage, type PageNote, type PageWords } from '../../../shared/browser-page'
import { messages, type Messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { answerBrowserTabRequest, tabOfContents } from '../../lib/browser-requests'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import {
  browserTabOf,
  focusAddressBar,
  setWebview,
  slotSizes,
  useBrowserStore,
  webviewOf,
  type BrowserTab,
  type WebviewElement,
} from '../../store/browser-store'
import { startExtensions, useExtensionStore } from '../../store/extension-store'
import { isSettingsPage } from '../../store/page-history'
import { browserTab } from '../../store/pane-layout'
import { tabStrip } from '../../store/session-order'
import { CARD_CORNER_CLASS } from '../main-card'
import { pageAnchor } from './browser-pane'

/** The size a page takes before a pane has shown it. */
const FIRST_SIZE = { width: 800, height: 600 }

/** What Electron's `<webview>` events carry, of what Hoot reads. */
interface WebviewEvent extends Event {
  url?: string
  httpResponseCode?: number
  isMainFrame?: boolean
  title?: string
  favicons?: string[]
  errorCode?: number
  errorDescription?: string
  channel?: string
  args?: unknown[]
  reason?: string
}

/** Chromium's error for a load that was stopped or replaced by another, which is no failure. */
const ABORTED = -3

/** What a page is to say in what it draws for notes. */
function pageWords({ browser: { page } }: Messages): PageWords {
  return { addNote: page.addNote, deleteNote: page.deleteNote, note: page.note('{number}') }
}

/**
 * A browser tab's page: a `<webview>` that lasts as long as the tab, from
 * when the tab has an address (`src`), over the tab's place in its pane
 * while a pane shows it (see `PageSlot`), as round as the main area's card
 * where it is at its corners, and otherwise hidden, at the size it had there.
 * Hidden, it draws nothing, so no picture of it can be taken: while one is
 * (`capturing`), it draws without being seen instead.
 */
const PageView = memo(function PageView({
  tab,
  src,
  shown,
}: {
  tab: BrowserTab
  src: string
  shown: boolean
}) {
  const t = useMessages()
  const ref = useRef<WebviewElement | null>(null)
  const { id } = tab
  const strip = tabStrip(tab.folder)

  // A page that is ready says it in the language picked meanwhile.
  useEffect(() => {
    void webviewOf(id)
      ?.send(BrowserMessage.words, pageWords(t))
      .catch(() => undefined)
  }, [id, t])

  useEffect(() => {
    const webview = ref.current
    if (webview === null) return
    const update = (
      changes: Parameters<ReturnType<typeof useBrowserStore.getState>['update']>[1],
    ) => useBrowserStore.getState().update(id, changes)
    const history = () => ({
      url: withFileAddresses(webview.getURL()),
      canGoBack: webview.canGoBack(),
      canGoForward: webview.canGoForward(),
    })
    const listeners: Record<string, (event: WebviewEvent) => void> = {
      'dom-ready': () => {
        setWebview(id, webview)
        // No event tells of a page without a title, which must not keep that of the one before it.
        update({ ...history(), title: pageTitle(webview.getTitle(), webview.getURL()) })
        void webview.send(BrowserMessage.words, pageWords(messages())).catch(() => undefined)
      },
      'did-start-loading': () => update({ loading: true }),
      'did-stop-loading': () => update({ loading: false, ...history() }),
      'did-frame-navigate': ({ isMainFrame, url = '', httpResponseCode }) => {
        if (isMainFrame !== true) return
        const missing = isMissingFile(url, httpResponseCode)
        update({ failure: missing ? messages().newTab.noSuchFile : null })
      },
      'did-navigate': () => update({ ...history(), favicon: null, notes: [], annotating: false }),
      'did-navigate-in-page': (event) => {
        if (event.isMainFrame === true) update(history())
      },
      'page-title-updated': (event) =>
        update({ title: pageTitle(event.title ?? '', webview.getURL()) }),
      'page-favicon-updated': (event) => update({ favicon: event.favicons?.[0] ?? null }),
      'did-fail-load': (event) => {
        if (event.isMainFrame !== true || event.errorCode === ABORTED) return
        update({
          failure: event.errorDescription || messages().browser.couldNotOpen,
          loading: false,
        })
      },
      'render-process-gone': () => update({ failure: messages().browser.stopped, loading: false }),
      'ipc-message': (event) => {
        const args = event.args ?? []
        switch (event.channel) {
          case BrowserMessage.notes:
            if (Array.isArray(args[0])) update({ notes: args[0] as PageNote[] })
            break
          case BrowserMessage.annotating:
            update({ annotating: args[0] === true })
            break
        }
      },
      // Pressing in the page makes its tab the current one, in its pane, focused.
      focus: () => {
        const app = useAppStore.getState()
        if (browserTabOf(id) !== undefined) app.selectTab(strip, browserTab(id), false)
      },
    }
    for (const [type, listener] of Object.entries(listeners)) {
      webview.addEventListener(type, listener as EventListener)
    }
    return () => {
      for (const [type, listener] of Object.entries(listeners)) {
        webview.removeEventListener(type, listener as EventListener)
      }
      setWebview(id, null)
    }
  }, [id, strip])

  const size = slotSizes.get(id) ?? FIRST_SIZE
  const visible = shown && tab.failure === null
  const style: CSSProperties = visible
    ? ({
        positionAnchor: pageAnchor(id),
        left: 'anchor(left)',
        top: 'anchor(top)',
        width: 'anchor-size(width)',
        height: 'anchor-size(height)',
      } as CSSProperties)
    : {
        left: 0,
        top: 0,
        width: size.width,
        height: size.height,
        ...(tab.capturing ? { opacity: 0 } : { visibility: 'hidden' }),
      }
  return (
    <webview
      ref={(node) => {
        ref.current = node as WebviewElement | null
      }}
      src={src}
      partition={BROWSER_PARTITION}
      // Present, so that what the page opens reaches Hoot, which opens it in a tab.
      {...({ allowpopups: '' } as unknown as { allowpopups?: boolean })}
      className={cn(
        'fixed',
        visible ? 'pointer-events-auto overflow-clip' : 'pointer-events-none',
        visible && tab.corners.left && CARD_CORNER_CLASS.left,
        visible && tab.corners.right && CARD_CORNER_CLASS.right,
      )}
      style={style}
      data-testid="browser-webview"
      data-browser-id={id}
      data-shown={visible}
    />
  )
})

/**
 * The pages of the window's browser tabs, which lie over the panes showing
 * them, each at its tab's place (see `PageSlot`), and above everything else
 * of the main area but what is drawn over panes, such as the box that shows
 * where a dragged tab goes. They stay where they are in the page while their
 * tabs move, as moving a `<webview>` in the page would load it again: so
 * they last while their tabs switch, move between panes, and while other
 * rows of tabs, other pages or the settings show. They load once the
 * extensions that are on run. Hoot's keys pressed in a page, the pages a page
 * opens, what extensions do with the tabs, and what hoot's browser commands
 * ask of the pages beside sessions come here too.
 */
export function BrowserLayer() {
  const tabs = useBrowserStore((state) => state.tabs)
  const shown = useBrowserStore((state) => state.shown)
  const settings = useAppStore((state) => isSettingsPage(state.currentPage))
  const ready = useExtensionStore((state) => state.ready)
  const any = tabs.length > 0

  useEffect(() => {
    if (any) startExtensions()
  }, [any])

  useEffect(() => {
    const stopOpening = api.onBrowserOpenRequested((contentsId, url, background) => {
      const tab = tabOfContents(contentsId)
      if (tab !== undefined) {
        useAppStore.getState().openBrowser(tab.folder, url, { focus: !background })
      }
    })
    const stopKeys = api.onBrowserKey((contentsId, key) => {
      const id = tabOfContents(contentsId)?.id
      if (key.kind === 'shortcut') useAppStore.getState().runShortcut(key.shortcut)
      else if (id !== undefined && key.kind === 'reload') webviewOf(id)?.reload()
      else if (id !== undefined) focusAddressBar(id)
    })
    const stopCommands = api.onBrowserTabCommand((contentsId, command) => {
      const tab = tabOfContents(contentsId)
      if (tab === undefined) return
      const { currentPage, selectTab, closeTab } = useAppStore.getState()
      const strip = tabStrip(tab.folder)
      if (command === 'close') closeTab(strip, browserTab(tab.id))
      // The settings stay, where the user may just have turned the extension on.
      else if (!isSettingsPage(currentPage)) selectTab(strip, browserTab(tab.id))
    })
    const stopRequests = api.onBrowserTabRequested((request) => {
      void answerBrowserTabRequest(request).then(
        (answer) => {
          if (answer !== null) api.answerBrowserTab(request.requestId, answer)
        },
        (error: unknown) =>
          api.answerBrowserTab(request.requestId, {
            ok: false,
            message: error instanceof Error ? error.message : String(error),
          }),
      )
    })
    return () => {
      stopOpening()
      stopKeys()
      stopCommands()
      stopRequests()
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-0 z-[5]" data-testid="browser-layer">
      {tabs.map(
        (tab) =>
          ready &&
          tab.src !== null && (
            <PageView
              key={tab.id}
              tab={tab}
              src={tab.src}
              shown={!settings && shown.includes(tab.id)}
            />
          ),
      )}
    </div>
  )
}

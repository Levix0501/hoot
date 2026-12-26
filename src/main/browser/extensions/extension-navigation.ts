import { webFrameMain, type WebContents, type WebFrameMain } from 'electron'
import { z } from 'zod'
import { method, type ApiMethods, type TellEvent } from './extension-api'
import type { ExtensionTabs } from './extension-tabs'

/** A frame of a page as `chrome.webNavigation` names it: a page's own is 0, and has none above it. */
function frameIds(frame: WebFrameMain | null | undefined): {
  frameId: number
  parentFrameId: number
} {
  const parent = frame?.parent ?? null
  if (frame == null || parent === null) return { frameId: 0, parentFrameId: -1 }
  return {
    frameId: frame.frameTreeNodeId,
    parentFrameId: parent.parent === null ? 0 : parent.frameTreeNodeId,
  }
}

/** Whether a page only went to another place in itself, from `before` to `after`. */
export function onlyFragmentChanged(before: string, after: string): boolean {
  return before !== after && before.replace(/#.*$/, '') === after.replace(/#.*$/, '')
}

const frameAsked = z.object({ tabId: z.number(), frameId: z.number().nullish() })

/** `chrome.webNavigation`: where the pages of the browser tabs, and the frames in them, go. */
export class ExtensionNavigation {
  constructor(
    private readonly tabs: ExtensionTabs,
    private readonly tell: TellEvent,
  ) {
    tabs.watch((page) => this.follow(page))
  }

  private follow(page: WebContents): void {
    const tabId = page.id
    const tell = (
      event: string,
      frame: WebFrameMain | null | undefined,
      url: string,
      more: Record<string, unknown> = {},
    ) => {
      const details = {
        tabId,
        url,
        timeStamp: Date.now(),
        processId: frame?.processId ?? -1,
        frameType: frame?.parent ? 'sub_frame' : 'outermost_frame',
        ...frameIds(frame),
        ...more,
      }
      this.tell(`webNavigation.${event}`, () => [details])
    }
    const transition = { transitionType: 'link', transitionQualifiers: [] }
    let address = ''
    page.on('did-start-navigation', ({ url, frame, isSameDocument }) => {
      if (!isSameDocument) tell('onBeforeNavigate', frame, url)
    })
    page.on('did-frame-navigate', (_event, url, _code, _text, isMainFrame, process, routing) => {
      if (isMainFrame) address = url
      tell('onCommitted', webFrameMain.fromId(process, routing), url, transition)
    })
    page.on('dom-ready', () => tell('onDOMContentLoaded', page.mainFrame, page.getURL()))
    page.on('did-frame-finish-load', (_event, isMainFrame, process, routing) => {
      const frame = webFrameMain.fromId(process, routing)
      const url = frame?.url ?? page.getURL()
      // Electron tells of the page's own as it is.
      if (!isMainFrame) tell('onDOMContentLoaded', frame, url)
      tell('onCompleted', frame, url)
    })
    page.on('did-fail-load', (_event, _code, error, url, _isMainFrame, process, routing) =>
      tell('onErrorOccurred', webFrameMain.fromId(process, routing), url, { error }),
    )
    page.on('did-navigate-in-page', (_event, url, isMainFrame, process, routing) => {
      const event =
        isMainFrame && onlyFragmentChanged(address, url)
          ? 'onReferenceFragmentUpdated'
          : 'onHistoryStateUpdated'
      if (isMainFrame) address = url
      tell(event, webFrameMain.fromId(process, routing), url, transition)
    })
  }

  private frames(tabId: number): Array<Record<string, unknown>> {
    return this.tabs.page(tabId).mainFrame.framesInSubtree.map((frame) => ({
      ...frameIds(frame),
      url: frame.url,
      processId: frame.processId,
      errorOccurred: false,
    }))
  }

  readonly methods: ApiMethods = {
    'webNavigation.getFrame': method(
      [frameAsked],
      (_caller, [{ tabId, frameId }]) =>
        this.frames(tabId).find((frame) => frame.frameId === (frameId ?? 0)) ?? null,
    ),
    'webNavigation.getAllFrames': method([frameAsked], (_caller, [{ tabId }]) =>
      this.frames(tabId),
    ),
  }
}

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { StyleSheet } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import type { WindowsPty } from '../../../src/shared/windows-pty'
import { clientOf } from '../state/hoot'
import type { AppMessage, PageMessage, PageOptions, TerminalKey } from './messages'
import { TERMINAL_PAGE } from './page.generated'

/** The terminal's font size on the phone, smaller than the desktop's 14 for the narrower screen. */
export const TERMINAL_FONT_SIZE = 12

/** The most output given to the web view at once, in characters. */
const MAX_BATCH = 256 * 1024

/** How long messages gather before they go to the web view, about a frame. */
const BATCH_MS = 16

export interface TerminalControls {
  paste(text: string): void
  key(key: TerminalKey): void
}

/**
 * What goes to the terminal's page: gathered for about a frame, then given
 * in one call, output written meanwhile in one piece, once the page is ready.
 */
class PagePipe {
  private queue: AppMessage[] = []
  private ready = false
  private scheduled: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly webview: { readonly current: WebView<object> | null }) {}

  post(message: AppMessage): void {
    this.queue.push(message)
    this.scheduled ??= setTimeout(() => this.flush(), BATCH_MS)
  }

  /**
   * The page is ready for messages. Returns whether it was before, when it
   * loaded again, as after its process went: what was meant for the page
   * it replaced is dropped.
   */
  opened(): boolean {
    const again = this.ready
    if (again) this.queue = []
    this.ready = true
    this.flush()
    return again
  }

  dispose(): void {
    if (this.scheduled !== null) clearTimeout(this.scheduled)
    this.scheduled = null
  }

  private flush(): void {
    this.dispose()
    if (!this.ready) return
    const messages = this.queue
    this.queue = []
    let batch: AppMessage[] = []
    let size = 0
    const send = () => {
      if (batch.length === 0) return
      this.webview.current?.injectJavaScript(
        `window.hootTerminal&&window.hootTerminal.receive(${JSON.stringify(batch)});true;`,
      )
      batch = []
      size = 0
    }
    for (const message of messages) {
      if (message.type !== 'write') {
        batch.push(message)
        continue
      }
      let rest = message.data
      while (rest.length > 0) {
        const part = rest.slice(0, MAX_BATCH - size)
        rest = rest.slice(part.length)
        const last = batch.at(-1)
        if (last?.type === 'write')
          batch[batch.length - 1] = { type: 'write', data: last.data + part }
        else batch.push({ type: 'write', data: part })
        size += part.length
        if (size >= MAX_BATCH) send()
      }
    }
    send()
  }
}

interface Props {
  computerId: string
  sessionId: string
  scheme: 'light' | 'dark'
  background: string
  windowsPty: WindowsPty | null
  /**
   * Whether the keyboard is up, taking room from the terminal for a while:
   * the terminal keeps its size meanwhile, its bottom rows in view.
   */
  keyboardUp: boolean
}

/**
 * A session's terminal on the phone: the desktop's xterm.js in a web view
 * (see `mobile/terminal`), which shows what the computer kept of the
 * session's screen and then its output, at the session's size, and tells
 * the computer how much room it has and what the user typed.
 */
export const TerminalView = forwardRef<TerminalControls, Props>(function TerminalView(
  { computerId, sessionId, scheme, background, windowsPty, keyboardUp },
  ref,
) {
  const webview = useRef<WebView<object>>(null)
  const [pipe] = useState(() => new PagePipe(webview))
  const keyboard = useRef(keyboardUp)
  // Before the page's room changes with the keyboard: it says so only once the layout changed.
  useLayoutEffect(() => {
    keyboard.current = keyboardUp
  }, [keyboardUp])

  useImperativeHandle(
    ref,
    () => ({
      paste: (text) => pipe.post({ type: 'paste', text }),
      key: (key) => pipe.post({ type: 'key', key }),
    }),
    [pipe],
  )

  useEffect(
    () =>
      clientOf(computerId)?.attach(sessionId, {
        reset: (size) => pipe.post({ type: 'reset', size }),
        write: (data) => pipe.post({ type: 'write', data }),
        resize: (cols, rows) => pipe.post({ type: 'resize', cols, rows }),
        hydrated: () => pipe.post({ type: 'hydrated' }),
      }),
    [computerId, sessionId, pipe],
  )

  useEffect(() => pipe.post({ type: 'scheme', scheme }), [pipe, scheme])

  useEffect(() => () => pipe.dispose(), [pipe])

  const onMessage = (event: WebViewMessageEvent) => {
    let message: PageMessage
    try {
      message = JSON.parse(event.nativeEvent.data) as PageMessage
    } catch {
      return
    }
    switch (message.type) {
      case 'ready':
        // A page loaded again shows the session anew.
        if (pipe.opened()) clientOf(computerId)?.reshow(sessionId)
        break
      case 'room':
        // The keyboard takes the room for a while only.
        if (!keyboard.current) {
          clientOf(computerId)?.setRoom(sessionId, { cols: message.cols, rows: message.rows })
        }
        break
      case 'input':
        clientOf(computerId)?.write(sessionId, message.data, message.binary)
        break
    }
  }

  // The scheme changes in place, by message: the page is not loaded again for it.
  const [initialScheme] = useState(scheme)
  const html = useMemo(() => {
    const options: PageOptions = { scheme: initialScheme, fontSize: TERMINAL_FONT_SIZE, windowsPty }
    // Set before the page's own script runs, as the terminal opens with them.
    return TERMINAL_PAGE.replace(
      '<head>',
      `<head><script>window.hootOptions=${JSON.stringify(options)}</script>`,
    )
  }, [initialScheme, windowsPty])

  return (
    // Its declaration's default type argument, `undefined`, would leave it no props.
    <WebView<object>
      ref={webview}
      style={[styles.webview, { backgroundColor: background }]}
      containerStyle={{ backgroundColor: background }}
      originWhitelist={['*']}
      source={{ html }}
      onMessage={onMessage}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      hideKeyboardAccessoryView
      keyboardDisplayRequiresUserAction
      allowsLinkPreview={false}
      textInteractionEnabled={false}
      setSupportMultipleWindows={false}
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      webviewDebuggingEnabled={__DEV__}
      onContentProcessDidTerminate={() => webview.current?.reload()}
      onRenderProcessGone={() => webview.current?.reload()}
    />
  )
})

const styles = StyleSheet.create({
  webview: { flex: 1 },
})

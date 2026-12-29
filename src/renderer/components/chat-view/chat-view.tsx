import {
  useLayoutEffect,
  useMemo,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { EMPTY_CHAT_VIEW, unsaidNotices } from '../../../shared/chat-view'
import { getTool } from '../../../shared/tools'
import { api } from '../../lib/api'
import { CHAT_READERS } from '../../lib/chat-readers'
import { useLasting } from '../../lib/lasting'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import type { UiSession } from '../../store/app-store'
import {
  addChatFiles,
  answerChat,
  chatField,
  showChat,
  stopChatTurn,
  useChatViews,
} from '../../store/chat-view-store'
import { COUNT_COLORS } from '../tasks/work-changes'
import { Button } from '../ui/button'
import { AskCard } from './ask-card'
import { Composer, composes } from './composer'
import { Conversation } from './conversation'
import { Notices } from './notice'

/** How long the agent waits for something the chat knows nothing of before it says so: what it asks comes a moment after. */
const UNKNOWN_ASK_MS = 1_000

/** Whether a click is on something that takes it, rather than on what there is to read. */
function onControl(event: MouseEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest('button, a[href], input, textarea, label') !== null
  )
}

/**
 * A session as a chat, over its terminal, in which its agent goes on: the
 * conversation, what the agent warns of now, and under it where a message is
 * written, or what the agent asks. What waits for the user in another way, as
 * a menu of the agent's does, is answered in the terminal. It takes the
 * keyboard as the terminal does, while its pane is the focused one
 * (`focused`); what is typed anywhere in it, dropped on it or pasted goes
 * into the message, and Escape stops the turn.
 */
export function ChatView({ session, focused }: { session: UiSession; focused: boolean }) {
  const { chatView } = useMessages()
  const { id } = session
  const view = useChatViews((state) => state.views[id])
  const tool = view?.tool ?? null
  const page = useRef<HTMLElement>(null)
  const ask = view?.content.asks[0]
  const card = useMemo(
    () => (ask === undefined || tool === null ? null : (CHAT_READERS[tool].askCard?.(ask) ?? null)),
    [ask, tool],
  )
  const { now, rows } = view?.content ?? EMPTY_CHAT_VIEW
  const notices = useMemo(() => {
    const said = now.length === 0 ? [] : (rows ?? []).filter(({ role }) => role === 'notice')
    return unsaidNotices(now, said)
  }, [now, rows])
  const waitsElsewhere = useLasting(
    view?.content.status === 'waiting' && ask === undefined,
    UNKNOWN_ASK_MS,
  )
  const field = ask !== undefined ? `ask:${ask.id}` : waitsElsewhere ? 'terminal' : 'message'

  // As its pane becomes the focused one, and where what had the keyboard here gave way to something else.
  const shown = useRef<string>(null)
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = focused ? field : null
    if (!focused || before === field) return
    const active = document.activeElement
    const free = active === document.body || page.current!.contains(active)
    if (before === null || free) chatField(id)?.focus({ preventScroll: true })
  }, [focused, field, id])

  if (view === undefined || tool === null) return null
  const { turn } = view.content
  const folder = session.worktreePath ?? session.projectRoot

  const onKeyDown = (event: KeyboardEvent) => {
    // What lies over the page, as a picture shown large, takes its own keys.
    if (composes(event) || !event.currentTarget.contains(event.target as Node)) return
    if (event.key === 'Escape') {
      if (turn !== null && !event.repeat) stopChatTurn(id)
      return
    }
    if (event.target !== event.currentTarget || event.altKey) return
    const command = event.metaKey || event.ctrlKey
    if (command ? event.key.toLowerCase() === 'v' : event.key.length === 1) chatField(id)?.focus()
  }

  const takesFiles = field === 'message'
  const allowDrop = (event: DragEvent) => {
    if (!takesFiles || !event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (event: DragEvent) => {
    const files = Array.from(event.dataTransfer.files)
    if (!takesFiles || files.length === 0) return
    event.preventDefault()
    void addChatFiles(id, files)
  }
  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.files)
    if (!takesFiles || files.length === 0) return
    // What is copied elsewhere, such as cells of a sheet, can come as a picture beside its text.
    const copied = files.some((file) => api.pathForFile(file) !== '')
    if (!copied && event.clipboardData.getData('text/plain') !== '') return
    event.preventDefault()
    void addChatFiles(id, files)
  }

  return (
    <section
      ref={page}
      tabIndex={-1}
      className={cn('absolute inset-0 z-10 flex flex-col bg-background outline-none', COUNT_COLORS)}
      aria-label={chatView.chat}
      onKeyDown={onKeyDown}
      onDragEnter={allowDrop}
      onDragOver={allowDrop}
      onDrop={onDrop}
      onPaste={onPaste}
      onClick={(event) => {
        // As a click in a terminal does, unless it selected something.
        if (onControl(event) || !(getSelection()?.isCollapsed ?? true)) return
        chatField(id)?.focus({ preventScroll: true })
      }}
      data-chat-view={id}
      data-testid="chat-view"
    >
      <Conversation sessionId={id} tool={tool} view={view} folder={folder} />
      <div className="mx-auto w-full max-w-3xl shrink-0 px-5 pb-2">
        <div
          className="flex flex-col gap-1.5 px-3.5 not-empty:pb-2.5"
          role="status"
          data-testid="chat-now"
        >
          <Notices notices={notices} />
        </div>
        {ask !== undefined && card !== null ? (
          <AskCard
            key={ask.id}
            ask={card}
            agent={ask.agent}
            folder={folder}
            onAnswer={(answer) => answerChat(id, ask.id, answer)}
          />
        ) : waitsElsewhere ? (
          <div
            tabIndex={-1}
            className="flex items-center gap-3 rounded-xl border py-2 pr-2 pl-3.5 text-sm shadow-sm outline-none"
            role="status"
            data-chat-field=""
            data-testid="chat-waits-in-terminal"
          >
            <span className="min-w-0 flex-1">
              {chatView.waitsInTerminal(getTool(session.toolId).label)}
            </span>
            <Button size="sm" onClick={() => showChat(id, false)}>
              {chatView.showTerminal}
            </Button>
          </div>
        ) : (
          <Composer sessionId={id} tool={tool} working={turn !== null} />
        )}
      </div>
    </section>
  )
}

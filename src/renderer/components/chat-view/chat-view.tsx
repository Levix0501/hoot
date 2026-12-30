import { PreviewCard } from '@base-ui/react/preview-card'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { EMPTY_CHAT_VIEW, unsaidNotices } from '../../../shared/chat-view'
import { getTool } from '../../../shared/tools'
import { api } from '../../lib/api'
import { firstAsks } from '../../lib/chat-readers'
import type { FilePlace } from '../../lib/file-previews'
import { useLasting } from '../../lib/lasting'
import { useMessages } from '../../lib/messages'
import { isSubmitKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import type { UiSession } from '../../store/app-store'
import {
  addChatFiles,
  addChatPicture,
  answerChat,
  chatField,
  showChat,
  stopChatTurn,
  useChatViews,
} from '../../store/chat-view-store'
import { findNamedFilesAgain } from '../../store/named-files'
import { pictureInChat, picturesInChat } from '../../store/pictures-in-chat'
import { COUNT_COLORS } from '../tasks/work-changes'
import { Button } from '../ui/button'
import { Arrivals, useArrival } from './arrivals'
import { AskCard } from './ask-card'
import { ChatMenu, pictureUnder } from './chat-menu'
import { ChatSessionProvider, type ChatSession } from './chat-session'
import { Composer, composes } from './composer'
import { Conversation } from './conversation'
import { FilePreviewCard } from './file-preview'
import { Notices } from './notice'
import { PictureViewer } from './picture-viewer'
import type { PlanAnswer } from './plan-reply'
import { TableViewer } from './table-viewer'

/** The type of what is dragged with a picture of a chat: the address it shows from. */
const DRAGGED_PICTURE = 'application/x-hoot-picture'

/** How long the agent waits for something the chat knows nothing of before it says so: what it asks comes a moment after. */
const UNKNOWN_ASK_MS = 1_000

/** Has a picture of the chat that begins to be dragged go along as that alone. */
function dragPicture({ target, dataTransfer }: DragEvent) {
  const src = pictureUnder(target)
  if (src === null) return
  dataTransfer.clearData()
  dataTransfer.setData(DRAGGED_PICTURE, src)
  dataTransfer.effectAllowed = 'copy'
}

/** Whether a click is on something that takes it, rather than on what there is to read. */
function onControl(event: MouseEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest('button, a[href], [role="link"], input, textarea, label') !== null
  )
}

/** That the agent waits for the user in its terminal, with the way there. */
function WaitsInTerminal({ session: { id, toolId } }: { session: UiSession }) {
  const { chatView } = useMessages()
  return (
    <div
      ref={useArrival('waits-in-terminal')}
      tabIndex={-1}
      className="flex items-center gap-3 rounded-xl border py-2 pr-2 pl-3.5 text-sm shadow-sm outline-none"
      role="status"
      data-chat-field=""
      data-testid="chat-waits-in-terminal"
    >
      <span className="min-w-0 flex-1">{chatView.waitsInTerminal(getTool(toolId).label)}</span>
      <Button size="sm" onClick={() => showChat(id, false)}>
        {chatView.showTerminal}
      </Button>
    </div>
  )
}

/**
 * A session as a chat, over its terminal, in which its agent goes on: the
 * conversation, what the agent warns of now, and under it where a message is
 * written, or what the agent asks, but for whether to go by its plan, which
 * the conversation has. What waits for the user in another way, as a menu of
 * the agent's does, is answered in the terminal. It takes the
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
  const { now, rows, asks } = view?.content ?? EMPTY_CHAT_VIEW
  const { plan, other } = useMemo(
    () => (tool === null ? { plan: null, other: null } : firstAsks(tool, asks)),
    [tool, asks],
  )
  const answersPlan = useRef<PlanAnswer>(null)
  const notices = useMemo(() => {
    const said = now.length === 0 ? [] : (rows ?? []).filter(({ role }) => role === 'notice')
    return unsaidNotices(now, said)
  }, [now, rows])
  const waitsElsewhere = useLasting(
    view?.content.status === 'waiting' && asks.length === 0,
    UNKNOWN_ASK_MS,
  )
  const field = other !== null ? `ask:${other.ask.id}` : waitsElsewhere ? 'terminal' : 'message'
  const writes = field === 'message'
  const folder = session.worktreePath ?? session.projectRoot
  const [preview] = useState(() => PreviewCard.createHandle<FilePlace>())
  /** The table that is shown large (see `TableViewer`). */
  const [table, showTable] = useState<string | null>(null)
  const chat = useMemo(
    (): ChatSession => ({ id, folder, writes, preview, showTable }),
    [id, folder, writes, preview],
  )

  // What it named before it made that is there once it is done.
  const isIdle = view?.content.status === 'idle'
  useEffect(() => {
    if (isIdle) findNamedFilesAgain(id)
  }, [isIdle, id])

  /** The address of the picture that is shown large. */
  const [large, setLarge] = useState<string | null>(null)
  const isLarge = large !== null
  // Those that come meanwhile, too.
  const pictures = useMemo(
    () => (isLarge && rows !== null ? picturesInChat(id) : []),
    [isLarge, rows, id],
  )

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

  const onKeyDown = (event: KeyboardEvent) => {
    // What lies over the page, as a picture shown large, takes its own keys.
    if (composes(event) || !event.currentTarget.contains(event.target as Node)) return
    if (event.key === 'Escape') {
      if (event.repeat) return
      if (answersPlan.current !== null) answersPlan.current.answer(false)
      else if (turn !== null) stopChatTurn(id)
      return
    }
    // Elsewhere than in the message box, which does so by itself.
    if (isSubmitKey(event) && !event.isDefaultPrevented()) {
      const draft = useChatViews.getState().drafts[id] ?? ''
      if (draft.trim() === '' && !event.repeat) answersPlan.current?.answer(true)
      return
    }
    if (event.target !== event.currentTarget || event.altKey) return
    const command = event.metaKey || event.ctrlKey
    if (command ? event.key.toLowerCase() === 'v' : event.key.length === 1) chatField(id)?.focus()
  }

  /** Whether what is dragged can be dropped where it is: a file anywhere, a picture of the chat in the message. */
  const takes = ({ target, dataTransfer: { types } }: DragEvent) =>
    writes &&
    (types.includes('Files') ||
      (types.includes(DRAGGED_PICTURE) && (target as Element).closest('[data-chat-composer]')))
  const allowDrop = (event: DragEvent) => {
    if (!takes(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (event: DragEvent) => {
    if (!takes(event)) return
    const src = event.dataTransfer.getData(DRAGGED_PICTURE)
    const files = Array.from(event.dataTransfer.files)
    if (src === '' && files.length === 0) return
    event.preventDefault()
    void (src === '' ? addChatFiles(id, files) : addChatPicture(id, pictureInChat(id, src)))
  }
  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.files)
    if (!writes || files.length === 0) return
    // What is copied elsewhere, such as cells of a sheet, can come as a picture beside its text.
    const copied = files.some((file) => api.pathForFile(file) !== '')
    if (!copied && event.clipboardData.getData('text/plain') !== '') return
    event.preventDefault()
    void addChatFiles(id, files)
  }

  return (
    <ChatSessionProvider value={chat}>
      <ChatMenu
        ref={page}
        tabIndex={-1}
        className={cn(
          'absolute inset-0 z-10 flex flex-col bg-background outline-none',
          COUNT_COLORS,
        )}
        aria-label={chatView.chat}
        onKeyDown={onKeyDown}
        onDragStart={dragPicture}
        onDragEnter={allowDrop}
        onDragOver={allowDrop}
        onDrop={onDrop}
        onPaste={onPaste}
        onWheel={() => {
          // The name it is of moves away from the pointer.
          if (preview.isOpen) preview.close()
        }}
        onClickCapture={(event) => {
          const src = pictureUnder(event.target)
          if (src === null) return
          // A small one is on a line that a click opens.
          event.stopPropagation()
          setLarge(src)
        }}
        onClick={(event) => {
          // As a click in a terminal does, unless it selected something.
          if (onControl(event) || !(getSelection()?.isCollapsed ?? true)) return
          chatField(id)?.focus({ preventScroll: true })
        }}
        data-chat-view={id}
        data-testid="chat-view"
      >
        <Conversation
          sessionId={id}
          tool={tool}
          view={view}
          folder={folder}
          plan={plan}
          answersPlan={answersPlan}
        />
        <Arrivals>
          <div className="mx-auto w-full max-w-3xl shrink-0 px-5 pb-2">
            <div
              className="flex flex-col gap-1.5 px-3.5 not-empty:pb-2.5"
              role="status"
              data-testid="chat-now"
            >
              <Notices notices={notices} />
            </div>
            {other !== null ? (
              <AskCard
                key={other.ask.id}
                ask={other.card}
                agent={other.ask.agent}
                folder={folder}
                onAnswer={(answer) => answerChat(id, other.ask.id, answer)}
              />
            ) : waitsElsewhere ? (
              <WaitsInTerminal session={session} />
            ) : (
              <Composer
                sessionId={id}
                tool={tool}
                working={turn !== null}
                onConfirm={() => answersPlan.current?.answer(true)}
              />
            )}
          </div>
        </Arrivals>
      </ChatMenu>
      <FilePreviewCard />
      <PictureViewer session={chat} pictures={pictures} src={large} onShow={setLarge} />
      <TableViewer session={chat} html={table} onClose={() => showTable(null)} />
    </ChatSessionProvider>
  )
}

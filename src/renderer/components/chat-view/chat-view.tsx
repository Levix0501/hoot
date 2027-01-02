import {
  useCallback,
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
import { isAgentTool } from '../../lib/call-words'
import type { ChatPicture } from '../../lib/chat-pictures'
import { CHAT_READERS, firstAsk } from '../../lib/chat-readers'
import { useLasting } from '../../lib/lasting'
import { liveTaskList } from '../../lib/live-tasks'
import { useMessages } from '../../lib/messages'
import { pastesFiles } from '../../lib/pasted-file'
import { isSubmitKey, isTypingOrOverlayTarget, isUndoKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import type { UiSession } from '../../store/app-store'
import {
  addChatFiles,
  addChatPicture,
  chatAsk,
  chatField,
  chatShown,
  isAsRewound,
  showChat,
  shownChat,
  stopChatTurn,
  undoRewind,
  useChatViews,
  waitingMessages,
} from '../../store/chat-view-store'
import { findNamedFilesAgain } from '../../store/named-files'
import { pictureInChat, picturesInChat } from '../../store/pictures-in-chat'
import { COUNT_COLORS } from '../tasks/work-changes'
import { ToolIcon } from '../tool-icon'
import { Button } from '../ui/button'
import { Arrivals, useArrival } from './arrivals'
import { ChatMenu, pictureUnder } from './chat-menu'
import { ChatSessionProvider, type ChatSession } from './chat-session'
import type { AskAnswer } from './choices'
import { Composer, composes, isAlone, rewrite, takesOwnClick } from './composer'
import { Conversation } from './conversation'
import { DockedTaskList } from './docked-task-list'
import type { ChatFindHandle } from './find-bar'
import { MessageDock } from './message-dock'
import { Notices } from './notice'
import { QuoteSelection } from './quote-selection'
import { PictureViewer } from './picture-viewer'
import { SubagentView } from './subagent-view'
import { TableViewer } from './table-viewer'
import { SessionTray } from './tray'
import { WaitingMessages } from './waiting-messages'

/** The type of what is dragged with a picture of a chat: the address it shows from. */
const DRAGGED_PICTURE = 'application/x-hoot-picture'

/** How long the agent waits for something the chat knows nothing of before it says so: what it asks comes a moment after. */
const UNKNOWN_ASK_MS = 1_000

/** Whether what the keys are at in what the agent asks is in sight; it comes there if not, so that no key answers what the user does not see. */
function showsAsk(sessionId: string): boolean {
  const card = chatAsk(sessionId)
  const view = card?.closest('[data-chat-scroller]')
  if (card == null || view == null) return true
  const lit = card.querySelector('[data-lit]') ?? card
  const isInSight = () => {
    const { top, bottom } = lit.getBoundingClientRect()
    const around = view.getBoundingClientRect()
    return top >= around.top - 1 && bottom <= around.bottom + 1
  }
  if (isInSight()) return true
  card.scrollIntoView({ block: 'end' })
  if (!isInSight()) lit.scrollIntoView({ block: 'nearest' })
  return false
}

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
  return takesOwnClick(event.target)
}

/** That the agent waits for the user in its terminal, with the way there. */
function WaitsInTerminal({ session: { id, toolId } }: { session: UiSession }) {
  const { chatView } = useMessages()
  return (
    <div
      ref={useArrival('waits-in-terminal')}
      tabIndex={-1}
      className="flex min-h-13 items-center gap-3 py-2 pr-2.5 pl-4 text-sm outline-none"
      role="status"
      data-chat-field=""
      data-testid="chat-waits-in-terminal"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <ToolIcon toolId={toolId} className="size-4 shrink-0" />
        {chatView.waitsInTerminal(getTool(toolId).label)}
      </span>
      <Button size="sm" className="rounded-full px-3" onClick={() => showChat(id, false)}>
        {chatView.showTerminal}
      </Button>
    </div>
  )
}

/**
 * A session as a chat, over its terminal, in which its agent goes on: the
 * conversation, with what the agent asks in it, what the agent warns of now,
 * and under it where a message is written. What waits for the user in another
 * way, as a menu of the agent's does, is answered in the terminal. It takes
 * the keyboard as the terminal does, while its pane is the focused one
 * (`focused`); what is typed anywhere in it, dropped on it or pasted goes
 * into the message. While none is written, or the card of what the agent asks
 * has the keyboard, keys answer that, to which Escape says no, or else it
 * stops the turn.
 */
export function ChatView({ session, focused }: { session: UiSession; focused: boolean }) {
  const { chatView } = useMessages()
  const { id, toolId } = session
  const told = useChatViews((state) => state.views[id])
  const rewind = useChatViews((state) => state.rewinds[id])
  const view = useMemo(
    () => (told === undefined ? undefined : shownChat(told, rewind)),
    [told, rewind],
  )
  const tool = view?.tool ?? view?.starting?.tool ?? null
  const page = useRef<HTMLElement>(null)
  /** What find is in the conversation, for its keys, which come before the chat's own. */
  const find = useRef<ChatFindHandle | null>(null)
  const { now, rows, asks } = view?.content ?? EMPTY_CHAT_VIEW
  const asked = useMemo(() => (tool === null ? null : firstAsk(tool, asks)), [tool, asks])
  const answers = useRef<AskAnswer>(null)
  const notices = useMemo(() => {
    const said = now.length === 0 ? [] : (rows ?? []).filter(({ role }) => role === 'notice')
    return unsaidNotices(now, said)
  }, [now, rows])
  const isBusy = (view?.content.status ?? 'idle') !== 'idle'
  // Read once, for both the conversation and the task card over the message box.
  const items = useMemo(
    () => (tool === null ? [] : CHAT_READERS[tool].items(rows ?? [], isBusy)),
    [tool, rows, isBusy],
  )
  const hasPendingTurn = view?.sending.some(({ waits }) => !waits) ?? false
  const liveTasks = useMemo(() => liveTaskList(items, { hasPendingTurn }), [items, hasPendingTurn])
  const waitsElsewhere = useLasting(
    view?.content.status === 'waiting' && asks.length === 0,
    UNKNOWN_ASK_MS,
  )
  const field = waitsElsewhere ? 'terminal' : 'message'
  const writes = field === 'message'
  const folder = session.worktreePath ?? session.projectRoot
  const railClosingAt = view?.railClosingAt ?? null
  const [railDelayMs] = useState<number | null>(() =>
    railClosingAt === null ? null : Math.max(0, Date.now() - railClosingAt),
  )
  /** The table that is shown large (see `TableViewer`). */
  const [table, showTable] = useState<string | null>(null)
  /** The subagent opened in place inside this session pane. */
  const [openSubagent, setOpenSubagent] = useState<{
    sessionId: string
    id: string
  } | null>(null)
  const activeSubagent = openSubagent?.sessionId === id ? openSubagent : null
  const handleOpenSubagent = useCallback(
    (callId: string) => {
      setOpenSubagent({ sessionId: id, id: callId })
    },
    [id],
  )
  const openSubagentCall = useMemo(() => {
    if (activeSubagent === null || tool === null || rows === null) return null
    for (const item of CHAT_READERS[tool].items(rows, isBusy)) {
      if (item.kind !== 'calls') continue
      for (const call of item.calls) {
        if (call.id === activeSubagent.id && isAgentTool(call.name)) return call
      }
    }
    return null
  }, [activeSubagent, tool, rows, isBusy])
  const inSubagent = openSubagentCall !== null
  /** The address of the picture that is shown large. */
  const [large, setLarge] = useState<string | null>(null)
  /** The diagram shown large, with the address it is at. */
  const [diagram, setDiagram] = useState<{ src: string; picture: ChatPicture } | null>(null)
  /** The address of the diagram shown large: kept through the fade-out, revoked as another comes or the chat goes. */
  const diagramUrl = useRef<string | null>(null)
  const showDiagram = useCallback(
    (svgXml: string) => {
      const url = URL.createObjectURL(new Blob([svgXml], { type: 'image/svg+xml' }))
      const previous = diagramUrl.current
      diagramUrl.current = url
      if (previous !== null) URL.revokeObjectURL(previous)
      setDiagram({
        src: url,
        picture: { src: url, name: chatView.diagram.unnamed, path: null },
      })
      setLarge(url)
    },
    [chatView.diagram.unnamed],
  )
  useEffect(
    () => () => {
      if (diagramUrl.current !== null) {
        URL.revokeObjectURL(diagramUrl.current)
        diagramUrl.current = null
      }
    },
    [],
  )
  const chat = useMemo(
    (): ChatSession => ({
      id,
      tool: toolId,
      folder,
      writes: writes && !inSubagent,
      showTable,
      showDiagram,
    }),
    [id, toolId, folder, writes, inSubagent, showTable, showDiagram],
  )

  // What it named before it made that is there once it is done.
  const isIdle = view?.content.status === 'idle'
  useEffect(() => {
    if (isIdle) findNamedFilesAgain(id)
  }, [isIdle, id])

  const isLarge = large !== null
  // Those that come meanwhile, too.
  const pictures = useMemo(
    () => (isLarge && rows !== null ? picturesInChat(id) : []),
    [isLarge, rows, id],
  )
  /** The diagram shown large is alone, with no arrows to the pictures of the chat. */
  const diagramPictures = useMemo(() => (diagram === null ? [] : [diagram.picture]), [diagram])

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
  const waiting = waitingMessages(view)
  const works = turn !== null

  /** Whether a key is for what the agent asks, which has the keyboard, or is typed where no message is written. */
  const takesKey = (event: KeyboardEvent): boolean => {
    const { current } = answers
    if (current === null) return false
    if (isSubmitKey(event)) {
      if (!event.repeat && showsAsk(id)) current.answer(true)
      return true
    }
    const does = isAlone(event) ? current.press?.(event) : null
    if (does == null) return false
    if (showsAsk(id)) does()
    return true
  }
  const writesMessage = () => chatShown(id).trim() !== ''
  /** The same in the message box; from a message that waits there, the card gets the keyboard first. */
  const takesFieldKey = (event: KeyboardEvent): boolean => {
    if (!writesMessage()) return takesKey(event)
    if (answers.current?.press === undefined) return false
    showsAsk(id)
    chatAsk(id)?.focus({ preventScroll: true })
    return true
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // What lies over the page, as a picture shown large, takes its own keys.
    if (composes(event) || !event.currentTarget.contains(event.target as Node)) return
    // Find closes first, before Escape stops the turn or says no to what the agent asks.
    if (find.current?.handleKey(event)) return
    if (event.key === 'Escape') {
      if (event.repeat) return
      if (inSubagent) {
        event.preventDefault()
        setOpenSubagent(null)
        return
      }
      if (answers.current === null) {
        if (turn !== null) stopChatTurn(id)
      } else if (showsAsk(id)) answers.current.answer(false)
      return
    }
    if (inSubagent) return
    // Once all they typed since is taken back, and the key is pressed anew.
    const isOnText = event.target !== chatField(id) && isTypingOrOverlayTarget(event.target)
    const undoes = isUndoKey(event) && !event.repeat && !event.isDefaultPrevented()
    if (undoes && !isOnText && isAsRewound(id)) {
      event.preventDefault()
      rewrite(id, () => undoRewind(id))
      return
    }
    // Elsewhere than in the message box, which does so by itself.
    const isOnAsk = event.target === chatAsk(id)
    const isOnPage = event.target === event.currentTarget || isOnAsk
    if ((isOnPage || isSubmitKey(event)) && !event.isDefaultPrevented()) {
      if ((isOnAsk || !writesMessage()) && takesKey(event)) {
        event.preventDefault()
        return
      }
    }
    if (!isOnPage || event.altKey) return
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
    if (!writes || !pastesFiles(event.clipboardData)) return
    event.preventDefault()
    void addChatFiles(id, Array.from(event.clipboardData.files))
  }

  const showClosingRail = railDelayMs !== null && railDelayMs < 220 && waiting.length === 0

  return (
    <ChatSessionProvider value={chat}>
      <QuoteSelection root={page} place={id} enabled={writes} />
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
        onClickCapture={(event) => {
          const src = pictureUnder(event.target)
          if (src === null) return
          // A small one is on a line that a click opens.
          event.stopPropagation()
          setLarge(src)
        }}
        onClick={(event) => {
          // As a click in a terminal does, unless it selected something.
          if (inSubagent || onControl(event) || !(getSelection()?.isCollapsed ?? true)) return
          chatField(id)?.focus({ preventScroll: true })
        }}
        data-chat-view={id}
        data-testid="chat-view"
      >
        {openSubagentCall !== null && (
          <SubagentView
            key={openSubagentCall.id}
            sessionId={id}
            tool={tool}
            call={openSubagentCall}
            folder={folder}
            onBack={() => setOpenSubagent(null)}
          />
        )}
        <Conversation
          sessionId={id}
          tool={tool}
          view={view}
          items={items}
          rewound={rewind !== undefined && view !== told}
          folder={folder}
          asked={asked}
          waitsElsewhere={waitsElsewhere}
          answers={answers}
          focused={focused}
          overlayOpen={large !== null || table !== null}
          findRef={find}
          hidden={inSubagent}
          onOpenSubagent={handleOpenSubagent}
        />
        <Arrivals>
          {/* What the dock is as wide as goes by (see message-dock.css). */}
          <div className={cn('@container/message shrink-0', inSubagent && 'hidden')}>
            <div className="mx-auto w-full max-w-3xl px-5 pb-3.5">
              <div
                className="flex flex-col gap-1.5 px-3.5 not-empty:pb-2.5"
                role="status"
                data-testid="chat-now"
              >
                <Notices notices={notices} />
              </div>
              {liveTasks !== null && <DockedTaskList sessionId={id} tasks={liveTasks} />}
              <MessageDock
                behind={
                  waiting.length > 0 ? (
                    <WaitingMessages sessionId={id} waiting={waiting} />
                  ) : showClosingRail ? (
                    <div
                      className="message-rail-closing relative -mx-0.75 overflow-hidden"
                      style={{ animationDelay: `-${railDelayMs}ms` }}
                      aria-hidden
                    >
                      <div className="message-start-surface h-[60px] rounded-t-2xl" />
                    </div>
                  ) : undefined
                }
                tray={<SessionTray session={session} />}
              >
                {waitsElsewhere ? (
                  <WaitsInTerminal session={session} />
                ) : (
                  <Composer
                    session={session}
                    tool={tool}
                    works={works}
                    stopsByKey={works && asked === null}
                    onAskKey={takesFieldKey}
                  />
                )}
              </MessageDock>
            </div>
          </div>
        </Arrivals>
      </ChatMenu>
      <PictureViewer
        session={chat}
        pictures={diagram !== null && large === diagram.src ? diagramPictures : pictures}
        src={large}
        onShow={setLarge}
      />
      <TableViewer session={chat} html={table} onClose={() => showTable(null)} />
    </ChatSessionProvider>
  )
}

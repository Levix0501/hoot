import { ArrowUp02Icon, PlusSignIcon, StopIcon } from '@hugeicons/core-free-icons'
import { EditorContent } from '@tiptap/react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { defaultEffortOf, hootModelOf, impliedModel } from '../../../shared/agent-models'
import {
  matchingCommands,
  type ChatViewCommand,
  type ChatViewTool,
} from '../../../shared/chat-view'
import { picturesOf, withPictures } from '../../../shared/chat-view-pictures'
import { quotedMessage, quotesOf, withoutQuote } from '../../lib/chat-quotes'
import { isFolderPath, type PanelFolder } from '../../../shared/files'
import { findProvider, OWN_PROVIDER_IDS } from '../../../shared/providers'
import { api } from '../../lib/api'
import { CHAT_READERS } from '../../lib/chat-readers'
import { listedMentions, mentionIndex } from '../../lib/mentions'
import { useMessages } from '../../lib/messages'
import { useHarnessState } from '../../lib/model-sources'
import {
  canMovePromptHistory,
  promptHistory,
  recalledAt,
  stepPromptHistory,
  type PromptHistoryEntry,
} from '../../lib/prompt-history'
import { toast } from '../../lib/toast'
import { useAppStore, type UiSession } from '../../store/app-store'
import {
  addChatFiles,
  chatField,
  chatShown,
  hasEarlier,
  sendChatMessage,
  sendWaitingNow,
  setChatDraft,
  setChatRecalled,
  showEarlier,
  stopChatTurn,
  useChatViews,
  waitingMessages,
} from '../../store/chat-view-store'
import { lookAtFolder, useFolderListing } from '../../store/folder-listing'
import { Icon } from '../icon'
import { rememberCommands, useCommands, type ListCommands } from './command-menu'
import { FieldMenu, menuRowId } from './field-menu'
import { KEEPS_KEYBOARD, SymbolButton, useDock } from './message-dock'
import {
  enterFolder,
  isAtStart,
  isAtTop,
  isOnFirstLine,
  isOnLastLine,
  leaveMention,
  pickMention,
  useMessageField,
  useOpenMention,
} from './message-field'
import { ModeMenu, nextMode } from './mode-menu'
import { ModelPicker, type PickedModel } from './model-picker'
import { EntryName } from './named'
import { DraftPictures } from './pictures'
import { QuotedPassages } from './quoted'

/** Whether a key press is part of writing with an input method, as the Enter that takes a word is, also in Chromium's last event of it. */
export function composes(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

/** Whether a key is pressed with no other. */
export function isAlone({ shiftKey, altKey, metaKey, ctrlKey }: KeyboardEvent): boolean {
  return !shiftKey && !altKey && !metaKey && !ctrlKey
}

/** What is clicked for its own sake, rather than to write in the message. */
const OWN_CLICK =
  'button, a[href], [role="link"], input, textarea, [contenteditable], label, [data-chat-find], [data-chat-tasks]'

/** Whether a click is on something that takes it, so the page leaves the keyboard there. */
export function takesOwnClick(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWN_CLICK) !== null
}

/** How high the text in a field is, which can have room for more. */
function textHeight(field: HTMLTextAreaElement): number {
  const { style } = field
  const { minHeight } = style
  style.minHeight = '0'
  const { paddingTop, paddingBottom } = getComputedStyle(field)
  const height = field.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
  style.minHeight = minHeight
  return height
}

/** Whether an arrow key has nowhere left to go in a field: up from its first line, or down from its last. */
export function leavesField(event: KeyboardEvent): boolean {
  const { key, currentTarget: field } = event
  const isUpOrDown = (key === 'ArrowUp' || key === 'ArrowDown') && isAlone(event)
  if (!isUpOrDown || !(field instanceof HTMLTextAreaElement)) return false
  if (textHeight(field) < 1.5 * parseFloat(getComputedStyle(field).lineHeight)) return true
  return key === 'ArrowUp' ? field.selectionEnd === 0 : field.selectionStart === field.value.length
}

/** How long history waits for earlier rows, in milliseconds. */
const EARLIER_MS = 2_000

/** Waits until earlier rows of `sessionId` come, or there are none left to load. */
function waitForEarlier(sessionId: string, rows: number): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      stop()
      window.clearTimeout(timer)
      resolve(ok)
    }
    const stop = useChatViews.subscribe((state) => {
      const view = state.views[sessionId]
      if (view === undefined) {
        finish(false)
        return
      }
      const now = view.content.rows?.length ?? 0
      if (now > rows || !view.content.earlier) finish(true)
    })
    const timer = window.setTimeout(() => finish(false), EARLIER_MS)
  })
}

/** Asks for earlier rows of `sessionId`, and waits until they come or the wait ends. */
async function loadEarlier(sessionId: string): Promise<boolean> {
  const view = useChatViews.getState().views[sessionId]
  if (view === undefined || !hasEarlier(view)) return false
  const rows = view.content.rows?.length ?? 0
  const waiting = waitForEarlier(sessionId, rows)
  showEarlier(sessionId)
  return waiting
}

/** Makes a change to what is in the message box of a session's chat, which gets the keyboard, with the caret at the end of that. */
export function rewrite(sessionId: string, change: () => void): void {
  flushSync(change)
  // The field has the caret there once its text is another.
  chatField(sessionId)?.focus({ preventScroll: true })
}

/** The button that adds files to the message. */
function AddFiles({ onFiles }: { onFiles: (files: readonly File[]) => void }) {
  const { chatView } = useMessages()
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <SymbolButton
        icon={PlusSignIcon}
        label={chatView.addFiles}
        onClick={() => input.current?.click()}
        data-testid="chat-add-files"
      />
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={({ currentTarget }) => {
          const files = Array.from(currentTarget.files ?? [])
          // So that the same one can be picked again.
          currentTarget.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
    </>
  )
}

/**
 * The box a message is written in, in a dock: Enter sends it, also while the
 * agent works, which reads it as soon as it can, and Shift+Enter starts a new
 * line. While a turn runs and nothing is written, the button stops it. Over a
 * message that starts with a slash are the commands it can become, which the
 * arrow keys go through and Enter or Tab takes, and after an at sign the files
 * and folders of its `folder`, where Tab goes into a folder. With nothing
 * written, a key is for the page first, as the one up from a message is, where
 * `onPageKey` takes it. What is written is kept by its `place` (see
 * `setChatDraft`). With a `historySessionId`, Up and Down walk the messages
 * of that session, without writing them as the draft.
 */
export function MessageBox({
  place,
  folder,
  placeholder,
  listCommands,
  takesAllCommands,
  works = false,
  disabled = false,
  onPageKey,
  onShiftTab,
  onCommandsOpenChange,
  onSend,
  onSendNow,
  onStop,
  onFiles,
  start,
  end,
  quoteSession,
  historySessionId,
}: {
  place: string
  /** The folder whose files a message can name. */
  folder: PanelFolder
  placeholder: string
  listCommands: ListCommands
  /** Whether a command is found by any part of its name (see `CHAT_READERS`). */
  takesAllCommands: boolean
  /** Whether a turn runs. */
  works?: boolean
  /** Whether sending is disabled (for example, while its folder is missing or offline). */
  disabled?: boolean
  onPageKey?: (event: KeyboardEvent) => boolean
  /** Called on Shift+Tab when no menu is open. */
  onShiftTab?: () => void
  /** Called whenever the menu of the commands, or of the files, opens or closes. */
  onCommandsOpenChange?: (open: boolean) => void
  onSend: () => void
  /** Ctrl+Enter on Windows and Linux, Cmd+Enter on macOS, in the session chat. */
  onSendNow?: () => void
  onStop?: () => void
  onFiles: (files: readonly File[]) => void
  /** What is under the text: after the button that adds files, and before the one that sends. */
  start?: ReactNode
  end?: ReactNode
  /** The session whose conversation a quote in the message can go back to. */
  quoteSession?: string
  /** The session whose sent messages Up and Down recall; none on the new-session page. */
  historySessionId?: string
}) {
  const { chatView } = useMessages()
  const { field } = useDock()
  const draft = useChatViews((state) => state.drafts[place] ?? '')
  const recalled = useChatViews((state) =>
    historySessionId === undefined ? undefined : state.recalled?.[historySessionId],
  )
  const historyView = useChatViews((state) =>
    historySessionId === undefined ? undefined : state.views[historySessionId],
  )
  const historyRewind = useChatViews((state) =>
    historySessionId === undefined ? undefined : state.rewinds[historySessionId],
  )
  const shown = recalled?.text ?? draft
  const { text, pictures } = useMemo(() => picturesOf(shown), [shown])
  const { quotes, rest } = useMemo(() => quotesOf(text), [text])
  const empty = shown.trim() === ''
  const stops = works && empty
  const history = useMemo(
    () => (historyView === undefined ? [] : promptHistory(historyView, historyRewind)),
    [historyView, historyRewind],
  )
  const historyAt = recalled === undefined ? -1 : recalledAt(history, recalled)
  const loadingEarlier = useRef(false)

  useLayoutEffect(() => {
    if (historySessionId === undefined || recalled === undefined) return
    if (historyAt === -1) {
      setChatRecalled(historySessionId, null)
      return
    }
    const entry = history[historyAt]!
    if (entry.id !== recalled.id) setChatRecalled(historySessionId, entry)
  }, [history, historyAt, historySessionId, recalled])

  const menuId = useId()
  const typed = /^\/(\S*)$/.exec(rest)?.[1] ?? null
  const commands = useCommands(listCommands, typed !== null)
  const matches = useMemo(
    () => (typed === null ? [] : matchingCommands(commands, typed, takesAllCommands)),
    [commands, typed, takesAllCommands],
  )
  const listing = useFolderListing(folder)
  const index = useMemo(() => mentionIndex(listing?.files ?? []), [listing])
  const [chosen, setChosen] = useState(0)
  // While it has the keyboard, until Escape closes it.
  const [closed, setClosed] = useState(true)

  const write = (written: string) => {
    const current = historySessionId === undefined ? draft : chatShown(historySessionId)
    const of = picturesOf(current)
    const quoted = quotesOf(of.text)
    setChatDraft(place, withPictures(quotedMessage(quoted.quotes, written), of.pictures))
  }
  const pick = ({ name }: ChatViewCommand) => write(`/${name} `)
  const dropQuote = (quote: number) => {
    setChatDraft(place, withPictures(withoutQuote(text, quote), pictures))
    field()?.focus()
  }

  const entriesNow = (): PromptHistoryEntry[] => {
    if (historySessionId === undefined) return []
    const { views, rewinds } = useChatViews.getState()
    const view = views[historySessionId]
    return view === undefined ? [] : promptHistory(view, rewinds[historySessionId])
  }

  const recall = (entry: PromptHistoryEntry) => {
    if (historySessionId === undefined) return
    setChatRecalled(historySessionId, entry)
  }

  const leaveHistory = () => {
    if (historySessionId === undefined) return
    setChatRecalled(historySessionId, null)
  }

  const moveHistory = async (key: 'ArrowUp' | 'ArrowDown') => {
    if (historySessionId === undefined) return
    const entries = entriesNow()
    const current = useChatViews.getState().recalled[historySessionId]
    const at = current === undefined ? -1 : recalledAt(entries, current)
    const from = at === -1 ? null : at
    if (key === 'ArrowUp' && from === 0) {
      const view = useChatViews.getState().views[historySessionId]
      if (view !== undefined && hasEarlier(view)) {
        if (loadingEarlier.current) return
        loadingEarlier.current = true
        const loaded = await loadEarlier(historySessionId)
        loadingEarlier.current = false
        if (!loaded) {
          toast.error(chatView.historyFailed)
          return
        }
        const next = entriesNow()
        const now = current === undefined ? -1 : recalledAt(next, current)
        if (now > 0) recall(next[now - 1]!)
        return
      }
    }
    const step = stepPromptHistory(from, entries.length, key)
    if (step === null) leaveHistory()
    else recall(entries[step]!)
  }

  useEffect(() => {
    if (historySessionId === undefined) return
    return () => setChatRecalled(historySessionId, null)
  }, [historySessionId])

  const attributes = useMemo(
    () => ({
      // As high as two lines, before there are any.
      class:
        'message-field max-h-[40vh] min-h-[calc(1.25rem+2.5*var(--content-rem))] w-full overflow-y-auto scrollbar-pr-4 pt-3.5 pb-1.5 pl-4 font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))] wrap-anywhere outline-none',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': chatView.message,
      'aria-autocomplete': 'list',
      'aria-placeholder': placeholder,
      'data-chat-field': '',
      'data-testid': 'chat-composer',
    }),
    [chatView.message, placeholder],
  )
  const editor = useMessageField({
    text: rest,
    attributes,
    onText: (written) => {
      setChosen(0)
      setClosed(false)
      if (historySessionId !== undefined) {
        const recalledNow = useChatViews.getState().recalled[historySessionId]
        if (recalledNow !== undefined) {
          const restNow = quotesOf(picturesOf(recalledNow.text).text).rest
          if (written === restNow) return
        }
      }
      write(written)
    },
  })
  const mention = useOpenMention(editor)
  const query = mention?.query ?? null
  const entries = useMemo(
    () => (query === null || listing === null ? [] : listedMentions(query, listing, index)),
    [query, listing, index],
  )
  const mentions = query !== null
  useEffect(() => {
    if (mentions) lookAtFolder(folder)
  }, [mentions, folder])

  const count = mentions ? entries.length : matches.length
  const active = Math.min(chosen, count - 1)
  const open = !closed && count > 0

  useEffect(() => {
    onCommandsOpenChange?.(open)
  }, [open, onCommandsOpenChange])

  const activeRow = open ? menuRowId(menuId, active) : null
  // After the editor, which the row that is picked depends on; ProseMirror leaves these be.
  useLayoutEffect(() => {
    const dom = editor.view.dom
    if (activeRow === null) {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-activedescendant')
      return
    }
    dom.setAttribute('aria-controls', menuId)
    dom.setAttribute('aria-activedescendant', activeRow)
  }, [editor, menuId, activeRow])
  const pickEntry = (path: string) => {
    if (mention !== null) pickMention(editor, mention, path)
  }

  const onMenuKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const takes = event.key === 'Tab' || event.key === 'Enter'
    if (step !== 0) setChosen((active + step + count) % count)
    else if (mention !== null) {
      const path = entries[active]!.path
      if (event.key === 'Escape') leaveMention(editor)
      else if (!takes) return
      // What is typed of a mention has no spaces.
      else if (event.key === 'Tab' && isFolderPath(path) && !/\s/.test(path)) {
        enterFolder(editor, mention, path)
      } else pickEntry(path)
    } else if (event.key === 'Escape') setClosed(true)
    // A name written whole is sent.
    else if (takes && (event.key === 'Tab' || matches[active]!.name !== typed)) {
      pick(matches[active]!)
    } else return
    event.preventDefault()
    // Escape stops the turn elsewhere.
    event.stopPropagation()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (composes(event)) return
    if (open && isAlone(event)) {
      onMenuKey(event)
      if (event.isDefaultPrevented()) return
    }
    if (
      !open &&
      event.key === 'Tab' &&
      event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      onShiftTab !== undefined
    ) {
      event.preventDefault()
      onShiftTab()
      return
    }
    // Here, as what is sent is no longer written once the page has the key.
    // While history is walked, Up and Down stay with it, even on one line.
    const leaves = event.key === 'ArrowUp' && isAlone(event) && isAtTop(editor)
    if (recalled === undefined && (empty || leaves) && onPageKey?.(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (recalled !== undefined && event.key === 'Escape' && isAlone(event)) {
      event.preventDefault()
      event.stopPropagation()
      leaveHistory()
      return
    }
    if (
      historySessionId !== undefined &&
      canMovePromptHistory({
        browsing: recalled !== undefined,
        key: event.key,
        alone: isAlone(event),
        collapsed: editor.state.selection.empty,
        atStart: isAtStart(editor) || empty,
        onFirstLine: isOnFirstLine(editor),
        onLastLine: isOnLastLine(editor),
        disabled,
      })
    ) {
      event.preventDefault()
      void moveHistory(event.key as 'ArrowUp' | 'ArrowDown')
      return
    }
    const sendsNow =
      api.primaryModifier === 'meta'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (event.key === 'Enter' && sendsNow && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      if (open || disabled) return
      if (onSendNow !== undefined) onSendNow()
      else if (!empty) onSend()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!empty && !disabled) onSend()
  }

  return (
    <>
      {open && !mentions && (
        <FieldMenu
          id={menuId}
          label={chatView.commands}
          rows={matches}
          keyOf={({ name }) => name}
          active={active}
          onActive={setChosen}
          onPick={pick}
          testId="chat-commands"
        >
          {({ name, description }) => (
            <>
              <span className="shrink-0">/{name}</span>
              <span className="min-w-0 truncate text-muted-foreground">{description}</span>
            </>
          )}
        </FieldMenu>
      )}
      {open && mentions && (
        <FieldMenu
          id={menuId}
          label={chatView.filesAndFolders}
          rows={entries}
          keyOf={({ path }) => path}
          active={active}
          onActive={setChosen}
          onPick={({ path }) => pickEntry(path)}
          testId="chat-files"
        >
          {({ path, folder: shownFolder }) => (
            <>
              <span className="max-w-full shrink-0 truncate" data-user-text="">
                <EntryName path={path} />
              </span>
              {/* The folder is cut off at its start, which says less than its end. */}
              <span
                className="min-w-0 truncate text-muted-foreground [direction:rtl]"
                data-user-text=""
              >
                <bdi>{shownFolder}</bdi>
              </span>
            </>
          )}
        </FieldMenu>
      )}
      {recalled !== undefined && historyAt !== -1 && (
        <p className="px-4 pt-2 text-[0.8125rem] text-muted-foreground" data-testid="chat-history">
          {chatView.history} {chatView.historyPosition(historyAt + 1, history.length)}
        </p>
      )}
      <QuotedPassages quotes={quotes} sessionId={quoteSession} onRemove={dropQuote} wide />
      {pictures.length > 0 && (
        <DraftPictures
          paths={pictures}
          onChange={(paths) => {
            setChatDraft(place, withPictures(text, paths))
            // The button that had the keyboard is gone.
            field()?.focus()
          }}
        />
      )}
      <EditorContent
        editor={editor}
        // Before the editor has the key.
        onKeyDownCapture={onKeyDown}
        onFocus={() => {
          setClosed(false)
          // So that the files are there once the first at sign is typed.
          if (listing === null) lookAtFolder(folder)
        }}
        onBlur={() => setClosed(true)}
      />
      <div className="flex items-center gap-0.5 px-2 pt-0.5 pb-2 text-[0.8125rem]">
        <AddFiles onFiles={onFiles} />
        {start}
        <span className="flex-1" />
        {end}
        <button
          type="button"
          className="ml-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:bg-foreground/12 disabled:text-background"
          aria-label={stops ? chatView.stop : chatView.send}
          disabled={!stops && (empty || disabled)}
          onClick={stops ? onStop : onSend}
          data-testid={stops ? 'chat-stop' : 'chat-send'}
          {...KEEPS_KEYBOARD}
        >
          {stops ? (
            <Icon icon={StopIcon} className="size-3 fill-current" />
          ) : (
            <Icon icon={ArrowUp02Icon} className="size-4" />
          )}
        </button>
      </div>
    </>
  )
}

/** The box a message to a session's agent is written in (see `MessageBox`). */
export function Composer({
  session,
  tool,
  works,
  stopsByKey,
  onAskKey,
}: {
  session: UiSession
  tool: ChatViewTool
  works: boolean
  /** Whether Escape stops what it does now. */
  stopsByKey: boolean
  onAskKey: (event: KeyboardEvent) => boolean
}) {
  const { id: sessionId } = session
  const { chatView } = useMessages()
  const settings = useChatViews((state) => state.views[sessionId]?.content.settings ?? null)
  const saved = useAppStore((state) =>
    session.savedSessionId === null
      ? undefined
      : state.savedSessions.find((each) => each.id === session.savedSessionId),
  )
  const providersState = useAppStore((state) => state.providers)
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const harnessState = useHarnessState(tool)
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const [pendingNew, setPendingNew] = useState<PickedModel | null>(null)
  const { projectRoot, worktreePath } = session
  const folder = useMemo(() => ({ projectRoot, worktreePath }), [projectRoot, worktreePath])

  const sessionProviderId = session.providerId ?? saved?.providerId ?? OWN_PROVIDER_IDS[tool]
  const sessionAgentId = saved?.agentId ?? session.agentId ?? null

  const liveModel = useMemo((): PickedModel => {
    const reported =
      settings?.model != null ? hootModelOf(tool, settings.model, sessionProviderId) : null
    const providerId = reported?.providerId ?? sessionProviderId
    const provider = findProvider(providersState?.providers ?? [], providerId)
    const agent =
      sessionAgentId === null
        ? undefined
        : providersState?.agents.find((each) => each.id === sessionAgentId)
    const model =
      reported?.model ??
      saved?.model ??
      agent?.model ??
      impliedModel(tool, provider, harnessState, catalogs)
    const effort =
      settings?.effort ??
      saved?.effort ??
      agent?.effort ??
      defaultEffortOf(tool, model, provider, harnessState, catalogs)
    return { agentId: sessionAgentId, harness: tool, providerId, model, effort }
  }, [
    settings,
    tool,
    sessionProviderId,
    providersState,
    sessionAgentId,
    saved,
    harnessState,
    catalogs,
  ])

  const shownModel = pendingNew ?? liveModel
  const modes = useMemo(
    () => (pendingNew === null ? (settings?.modes ?? []) : []),
    [pendingNew, settings?.modes],
  )
  const mode = settings?.mode ?? null

  const listCommands = useCallback(async () => {
    const listed = await api.listChatViewCommands(sessionId)
    rememberCommands(tool, listed)
    return listed
  }, [sessionId, tool])

  const onShiftTab = useCallback(() => {
    const next = nextMode(modes, mode)
    if (next !== null) void api.changeChatViewSettings(sessionId, { mode: next })
  }, [modes, mode, sessionId])

  const view = useChatViews((state) => state.views[sessionId])
  const answersAsk = view?.content.asks[0]?.agent === null
  const turn = view?.content.turn ?? null
  const onSend = () => {
    if (pendingNew !== null) {
      const text = chatShown(sessionId).trimEnd()
      if (text === '') return
      setChatDraft(sessionId, '')
      const target = pendingNew
      setPendingNew(null)
      void newWorktreeSession(
        session.projectRoot,
        session.worktreePath,
        target.agentId ?? undefined,
        {
          firstMessage: text,
          providerId: target.providerId,
          model: target.model,
          effort: target.effort,
        },
      )
      return
    }
    sendChatMessage(sessionId, sessionId, false, turn !== null && !answersAsk ? 'queue' : 'now')
  }
  const onSendNow = () => {
    if (pendingNew !== null) {
      onSend()
      return
    }
    if (turn === null) {
      onSend()
      return
    }
    const text = chatShown(sessionId).trimEnd()
    if (text !== '') {
      sendChatMessage(sessionId, sessionId, false, answersAsk ? 'now' : 'steer')
      return
    }
    const first = view === undefined ? undefined : waitingMessages(view).find(({ canGo }) => canGo)
    if (first !== undefined) sendWaitingNow(sessionId, first.text)
  }

  return (
    <MessageBox
      place={sessionId}
      folder={folder}
      placeholder={stopsByKey ? chatView.messageOrStop : chatView.message}
      listCommands={listCommands}
      takesAllCommands={CHAT_READERS[tool].takesAllCommands}
      works={works}
      onPageKey={onAskKey}
      onShiftTab={modes.length > 1 ? onShiftTab : undefined}
      onSend={onSend}
      onSendNow={onSendNow}
      onStop={() => void stopChatTurn(sessionId)}
      onFiles={(files) => void addChatFiles(sessionId, files)}
      quoteSession={sessionId}
      historySessionId={sessionId}
      start={
        modes.length > 0 && (
          <ModeMenu
            mode={mode}
            modes={modes}
            onPick={(picked) => void api.changeChatViewSettings(sessionId, { mode: picked })}
          />
        )
      }
      end={
        <ModelPicker
          projectRoot={session.projectRoot}
          current={shownModel}
          session={{ agentId: sessionAgentId, harness: tool, providerId: sessionProviderId }}
          startsAnew={pendingNew !== null}
          onPickModel={(next, startsAnew) => {
            if (startsAnew) {
              setPendingNew(next)
            } else {
              setPendingNew(null)
              void api.changeChatViewSettings(sessionId, {
                providerId: next.providerId,
                model: next.model,
              })
            }
          }}
          onPickEffort={(effort) => {
            if (pendingNew !== null) {
              setPendingNew({ ...pendingNew, effort })
            } else {
              void api.changeChatViewSettings(sessionId, { effort })
            }
          }}
        />
      }
    />
  )
}

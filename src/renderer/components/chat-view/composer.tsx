import { ArrowUp02Icon, PlusSignIcon, StopIcon } from '@hugeicons/core-free-icons'
import {
  useCallback,
  useEffect,
  useId,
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
import { findProvider, OWN_PROVIDER_IDS } from '../../../shared/providers'
import { api } from '../../lib/api'
import { CHAT_READERS } from '../../lib/chat-readers'
import { useMessages } from '../../lib/messages'
import { useHarnessState } from '../../lib/model-sources'
import { useAppStore, type UiSession } from '../../store/app-store'
import {
  addChatFiles,
  chatField,
  sendChatMessage,
  setChatDraft,
  stopChatTurn,
  useChatViews,
} from '../../store/chat-view-store'
import { Icon } from '../icon'
import {
  CommandMenu,
  commandRowId,
  rememberCommands,
  useCommands,
  type ListCommands,
} from './command-menu'
import { KEEPS_KEYBOARD, SymbolButton, useDock } from './message-dock'
import { ModeMenu, nextMode } from './mode-menu'
import { ModelPicker, type PickedModel } from './model-picker'
import { DraftPictures } from './pictures'

/** Whether a key press is part of writing with an input method, as the Enter that takes a word is, also in Chromium's last event of it. */
export function composes(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

/** Whether a key is pressed with no other. */
export function isAlone({ shiftKey, altKey, metaKey, ctrlKey }: KeyboardEvent): boolean {
  return !shiftKey && !altKey && !metaKey && !ctrlKey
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

/** Makes a change to what is in the message box of a session's chat, which gets the keyboard, with the caret at the end of that. */
export function rewrite(sessionId: string, change: () => void): void {
  flushSync(change)
  const field = chatField(sessionId)
  field?.focus({ preventScroll: true })
  if (!(field instanceof HTMLTextAreaElement)) return
  field.setSelectionRange(field.value.length, field.value.length)
  field.scrollTop = field.scrollHeight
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
 * arrow keys go through and Enter or Tab takes. With nothing written, a key is
 * for the page first, as the one up from a message is, where `onPageKey` takes
 * it. What is written is kept by its `place` (see `setChatDraft`).
 */
export function MessageBox({
  place,
  placeholder,
  listCommands,
  takesAllCommands,
  works = false,
  disabled = false,
  onPageKey,
  onShiftTab,
  onCommandsOpenChange,
  onSend,
  onStop,
  onFiles,
  start,
  end,
}: {
  place: string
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
  /** Called whenever the `/` command menu opens or closes. */
  onCommandsOpenChange?: (open: boolean) => void
  onSend: () => void
  onStop?: () => void
  onFiles: (files: readonly File[]) => void
  /** What is under the text: after the button that adds files, and before the one that sends. */
  start?: ReactNode
  end?: ReactNode
}) {
  const { chatView } = useMessages()
  const { field } = useDock()
  const draft = useChatViews((state) => state.drafts[place] ?? '')
  const { text, pictures } = useMemo(() => picturesOf(draft), [draft])
  const empty = draft.trim() === ''
  const stops = works && empty

  const menuId = useId()
  const typed = /^\/(\S*)$/.exec(text)?.[1] ?? null
  const commands = useCommands(listCommands, typed !== null)
  const matches = useMemo(
    () => (typed === null ? [] : matchingCommands(commands, typed, takesAllCommands)),
    [commands, typed, takesAllCommands],
  )
  const [chosen, setChosen] = useState(0)
  const active = Math.min(chosen, matches.length - 1)
  // While it has the keyboard, until Escape closes it.
  const [closed, setClosed] = useState(true)
  const open = !closed && matches.length > 0

  useEffect(() => {
    onCommandsOpenChange?.(open)
  }, [open, onCommandsOpenChange])

  const write = (written: string) => setChatDraft(place, withPictures(written, pictures))
  const pick = ({ name }: ChatViewCommand) => write(`/${name} `)

  const onMenuKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const command = matches[active]!
    if (step !== 0) setChosen((active + step + matches.length) % matches.length)
    else if (event.key === 'Escape') setClosed(true)
    // A name written whole is sent.
    else if (event.key === 'Tab' || (event.key === 'Enter' && command.name !== typed)) pick(command)
    else return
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
    if ((empty || (event.key === 'ArrowUp' && leavesField(event))) && onPageKey?.(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!empty && !disabled) onSend()
  }

  return (
    <>
      {open && (
        <CommandMenu
          id={menuId}
          commands={matches}
          active={active}
          onActive={setChosen}
          onPick={pick}
        />
      )}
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
      <textarea
        rows={1}
        // Room for two lines, before there are any.
        className="block field-sizing-content max-h-[40vh] min-h-[calc(1.25rem+2.5*var(--content-rem))] w-full resize-none scrollbar-pr-4 bg-transparent pt-3.5 pb-1.5 pl-4 font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))] outline-none placeholder:text-muted-foreground/75"
        placeholder={placeholder}
        aria-label={chatView.message}
        aria-autocomplete="list"
        aria-controls={open ? menuId : undefined}
        aria-activedescendant={open ? commandRowId(menuId, active) : undefined}
        value={text}
        onChange={(event) => {
          setChosen(0)
          setClosed(false)
          write(event.target.value)
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setClosed(false)}
        onBlur={() => setClosed(true)}
        data-chat-field=""
        data-testid="chat-composer"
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

  const onSend = () => {
    if (pendingNew !== null) {
      const text = (useChatViews.getState().drafts[sessionId] ?? '').trimEnd()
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
    sendChatMessage(sessionId)
  }

  return (
    <MessageBox
      place={sessionId}
      placeholder={stopsByKey ? chatView.messageOrStop : chatView.message}
      listCommands={listCommands}
      takesAllCommands={CHAT_READERS[tool].takesAllCommands}
      works={works}
      onPageKey={onAskKey}
      onShiftTab={modes.length > 1 ? onShiftTab : undefined}
      onSend={onSend}
      onStop={() => void stopChatTurn(sessionId)}
      onFiles={(files) => void addChatFiles(sessionId, files)}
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

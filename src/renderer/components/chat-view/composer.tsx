import { ArrowUp02Icon, StopIcon } from '@hugeicons/core-free-icons'
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import {
  matchingCommands,
  type ChatViewCommand,
  type ChatViewTool,
} from '../../../shared/chat-view'
import { picturesOf, withPictures } from '../../../shared/chat-view-pictures'
import { CHAT_READERS } from '../../lib/chat-readers'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import {
  chatField,
  sendChatMessage,
  setChatDraft,
  stopChatTurn,
  useChatViews,
} from '../../store/chat-view-store'
import { Icon } from '../icon'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '../ui/input-group'
import { CommandMenu, commandRowId, useCommands } from './command-menu'
import { DraftPictures } from './pictures'

/** Whether a key press is part of writing with an input method, as the Enter that takes a word is, also in Chromium's last event of it. */
export function composes(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

/** Whether a key is pressed with no other. */
export function isAlone({ shiftKey, altKey, metaKey, ctrlKey }: KeyboardEvent): boolean {
  return !shiftKey && !altKey && !metaKey && !ctrlKey
}

/** Whether an arrow key has nowhere left to go in a field: up from its first line, or down from its last. */
export function leavesField(event: KeyboardEvent): boolean {
  const { key, currentTarget: field } = event
  const isUpOrDown = (key === 'ArrowUp' || key === 'ArrowDown') && isAlone(event)
  if (!isUpOrDown || !(field instanceof HTMLTextAreaElement)) return false
  const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(field)
  const lines = field.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
  if (lines < 1.5 * parseFloat(lineHeight)) return true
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

/**
 * Where a message is written: Enter sends it, also while the agent works,
 * which reads it as soon as it can, and Shift+Enter starts a new line. While
 * a turn runs and nothing is written, the button stops it. Over a message
 * that starts with a slash are the commands it can become, which the arrow
 * keys go through and Enter or Tab takes. With nothing written, a key is for
 * what the agent asks, as the one up from a message is, where `onAskKey`
 * takes it.
 */
export function Composer({
  sessionId,
  tool,
  working,
  onAskKey,
}: {
  sessionId: string
  tool: ChatViewTool
  working: boolean
  onAskKey: (event: KeyboardEvent) => boolean
}) {
  const { chatView } = useMessages()
  const draft = useChatViews((state) => state.drafts[sessionId] ?? '')
  const { text, pictures } = useMemo(() => picturesOf(draft), [draft])
  const empty = draft.trim() === ''

  const menuId = useId()
  const typed = /^\/(\S*)$/.exec(text)?.[1] ?? null
  const commands = useCommands(sessionId, typed !== null)
  const matches = useMemo(
    () =>
      typed === null ? [] : matchingCommands(commands, typed, CHAT_READERS[tool].takesAllCommands),
    [commands, typed, tool],
  )
  const [chosen, setChosen] = useState(0)
  const active = Math.min(chosen, matches.length - 1)
  // While it has the keyboard, until Escape closes it.
  const [closed, setClosed] = useState(true)
  const open = !closed && matches.length > 0

  const write = (written: string) => setChatDraft(sessionId, withPictures(written, pictures))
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
    // Here, as what is sent is no longer written once the page has the key.
    if ((empty || (event.key === 'ArrowUp' && leavesField(event))) && onAskKey(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!empty) sendChatMessage(sessionId)
  }

  return (
    <div className="relative" data-chat-composer="">
      {open && (
        <CommandMenu
          id={menuId}
          commands={matches}
          active={active}
          onActive={setChosen}
          onPick={pick}
        />
      )}
      <InputGroup
        className={cn(
          'flex-wrap items-end rounded-xl shadow-sm has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30',
          // It has the keyboard nearly all the time, which a ring around it would make too much of.
          'has-[[data-slot=input-group-control]:focus-visible]:border-foreground/25 has-[[data-slot=input-group-control]:focus-visible]:ring-0',
        )}
      >
        {pictures.length > 0 && (
          <DraftPictures
            paths={pictures}
            onChange={(paths) => {
              setChatDraft(sessionId, withPictures(text, paths))
              // The button that had the keyboard is gone.
              chatField(sessionId)?.focus()
            }}
          />
        )}
        <InputGroupTextarea
          rows={1}
          className="max-h-[40vh] min-h-0 self-center px-3.5 py-3 font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))]"
          placeholder={chatView.message}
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
        <InputGroupAddon
          align="inline-end"
          // As tall as the field with one line, however large that is: the button is in its middle.
          className="h-[calc(1.5rem+1.25*var(--content-rem))] min-h-11 py-0 pr-1.5 has-[>button]:mr-0"
        >
          {working && empty ? (
            <InputGroupButton
              variant="secondary"
              size="icon-sm"
              className="rounded-lg"
              aria-label={chatView.stop}
              onClick={() => stopChatTurn(sessionId)}
              data-testid="chat-stop"
            >
              <Icon icon={StopIcon} className="size-3 fill-current" />
            </InputGroupButton>
          ) : (
            <InputGroupButton
              variant="default"
              size="icon-sm"
              className="rounded-lg"
              aria-label={chatView.send}
              disabled={empty}
              onClick={() => sendChatMessage(sessionId)}
              data-testid="chat-send"
            >
              <Icon icon={ArrowUp02Icon} />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

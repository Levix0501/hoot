import { Cancel01Icon, FlashIcon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { filePicture } from '../../lib/chat-pictures'
import { useMessages } from '../../lib/messages'
import { formatModShortcut } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import {
  sendWaitingNow,
  takeBackMessage,
  useChatViews,
  type WaitingMessage,
} from '../../store/chat-view-store'
import { COMES_UP, useArrival } from './arrivals'
import { rewrite } from './composer'
import { SymbolButton } from './message-dock'

/** How high a card stands over the box, how far it goes on behind that, and how much shows of the ones behind it and at how much less at their sides, in `rem`. */
const ROW = 2.25
const TUCK = 1.25
const PEEK = 0.3125
const NARROWER = 0.625

/** How many of the cards behind the first show, and how many messages do without scrolling once all of them are to. */
const MOST_BEHIND = 2
const MOST_ROWS = 8

/** How long the pointer is on the cards before they show all of the messages, and off them before they no longer do, in milliseconds. */
const OPENS_MS = 90
const SHUTS_MS = 140

const CARD = 'message-behind absolute inset-x-0 bottom-0'

/** What a message says on one line, after its pictures. */
function Words({ message }: { message: string }) {
  const { text, pictures } = useMemo(() => picturesOf(message), [message])
  return (
    <>
      {pictures.length > 0 && (
        <span className="flex shrink-0 gap-1">
          {pictures.map((path) => (
            <img
              key={path}
              src={filePicture(path).src}
              alt=""
              draggable={false}
              className="size-5 rounded-sm border object-cover"
            />
          ))}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate" data-user-text="">
        {text}
      </span>
    </>
  )
}

/** The shortcut that sends a waiting message now, as the tooltip shows it. */
export function sendNowKeys(): string {
  return formatModShortcut({ key: 'Enter' })
}

/** Send now, edit, and delete for one waiting message. */
function RowActions({
  sessionId,
  text,
  sendNow,
}: {
  sessionId: string
  text: string
  sendNow: boolean
}) {
  const { chatView, common } = useMessages()
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {sendNow && (
        <SymbolButton
          icon={FlashIcon}
          label={chatView.sendNow}
          keys={sendNowKeys()}
          iconClassName="size-3.5"
          onClick={() => sendWaitingNow(sessionId, text)}
          data-testid="chat-send-now"
        />
      )}
      <SymbolButton
        icon={PencilEdit02Icon}
        label={chatView.takeBack}
        iconClassName="size-3.5"
        onClick={() => rewrite(sessionId, () => takeBackMessage(sessionId, text, true))}
        data-testid="chat-take-back"
      />
      <SymbolButton
        icon={Cancel01Icon}
        label={common.delete}
        iconClassName="size-3.5"
        onClick={() => takeBackMessage(sessionId, text)}
        data-testid="chat-drop-waiting"
      />
    </span>
  )
}

/**
 * The messages a session's agent has yet to read, the next one first, on cards
 * that come up from behind the box: the first shows, and how many there are
 * besides. While the pointer is on them all do, over the conversation, which
 * stays where it is. Those the agent gives back can be taken out, or back to
 * where messages are written. While a turn runs, Send now puts one of them
 * into that turn.
 */
export function WaitingMessages({
  sessionId,
  waiting,
}: {
  sessionId: string
  /** At least one. */
  waiting: readonly WaitingMessage[]
}) {
  const { chatView } = useMessages()
  const running = useChatViews((state) => state.views[sessionId]?.content.turn != null)
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const point = (isOn: boolean) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(isOn), isOn ? OPENS_MS : SHUTS_MS)
  }
  const more = waiting.length - 1
  const behind = Math.min(MOST_BEHIND, more)
  const rows = open ? Math.min(MOST_ROWS, waiting.length) : 1
  return (
    <div
      ref={useArrival('waiting-messages', COMES_UP)}
      className="relative text-[0.8125rem]"
      style={{ height: `${ROW + TUCK + behind * PEEK}rem`, marginBottom: `-${TUCK}rem` }}
      onMouseEnter={() => point(true)}
      onMouseLeave={() => point(false)}
      onFocus={() => setOpen(true)}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) setOpen(false)
      }}
      data-testid="chat-waiting"
    >
      {Array.from({ length: behind }, (_, index) => behind - index).map((place) => (
        <div
          key={place}
          className={cn(CARD, open && 'opacity-0')}
          style={{
            height: `${ROW + TUCK + place * PEEK}rem`,
            insetInline: `${place * NARROWER}rem`,
          }}
          aria-hidden
        />
      ))}
      <ol
        className={cn(
          CARD,
          'flex flex-col-reverse overflow-x-hidden transition-[height] duration-220 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none',
          open && waiting.length > MOST_ROWS ? 'overflow-y-auto' : 'overflow-y-hidden',
        )}
        style={{ height: `${ROW * rows + TUCK}rem`, paddingBottom: `${TUCK}rem` }}
        aria-label={chatView.queued}
      >
        {waiting.map(({ text, canGo }, index) => (
          <li
            key={index}
            className="flex shrink-0 items-center gap-2.5 pr-1.5 pl-3 not-last:shadow-[inset_0_0.5px_0_var(--border)]"
            style={{ height: `${ROW}rem` }}
            inert={!open && index > 0}
          >
            <span className="w-3.5 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <Words message={text} />
            {index === 0 && !open && more > 0 && (
              <span className="shrink-0 pr-1.5 text-xs text-muted-foreground tabular-nums">
                +{more}
              </span>
            )}
            {canGo && (
              <span
                className={cn(
                  'flex shrink-0',
                  !open && 'pointer-events-none -ml-2.5 w-0 opacity-0',
                )}
              >
                <RowActions sessionId={sessionId} text={text} sendNow={running} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

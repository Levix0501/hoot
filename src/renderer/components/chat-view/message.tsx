import './message.css'
import { Redo03Icon, Undo03Icon } from '@hugeicons/core-free-icons'
import { memo, useMemo } from 'react'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { quotesOf } from '../../lib/chat-quotes'
import { namesPastedPicture } from '../../../shared/claude-conversation'
import { getTool } from '../../../shared/tools'
import { momentText } from '../../lib/days'
import { fileMention } from '../../lib/file-mentions'
import { messagePieces } from '../../lib/message-pieces'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { rewindChat, undoRewind, useChatViews } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { useToday } from '../time-ago'
import { useArrival } from './arrivals'
import { CardButton, CopyButton } from './card'
import { useChatSession } from './chat-session'
import { rewrite } from './composer'
import { EntryName, NamedFile, PageLink } from './named'
import { MessagePictures } from './pictures'
import { QuotedPassages } from './quoted'

/** A longer message of the user's scrolls in its bubble. */
const LONG_MESSAGE = { lines: 16, length: 1_600 }
/** How high it is then: eleven lines, and half of the next, which tells that it goes on. */
const LONG_HEIGHT = 'max-h-[calc(0.5rem+17.75*var(--content-rem))]'

/**
 * How far a message is from what came before it, and from what the agent does
 * on it, with the gap there is between any two things in a conversation taken
 * off; those that come one after the other are closer to each other.
 */
const MESSAGE_GAPS = cn(
  'not-first:mt-[calc(2*var(--content-rem)-0.75rem)] not-last:mb-[calc(2.875*var(--content-rem)-0.75rem)]',
  'has-[+[data-chat-message]]:mb-0 [[data-chat-message]+&]:mt-5',
)

/** Text of the size of content. */
const TEXT = 'font-content text-(length:--content-font-size)/[calc(1.5*var(--content-rem))]'

/** Code between backquotes, or the file it names. */
function SentCode({ text }: { text: string }) {
  const code = text.slice(1, -1)
  const mention = useMemo(() => fileMention(code), [code])
  const shown = <code>{code}</code>
  return mention === null ? shown : <NamedFile mention={mention} otherwise={shown} />
}

/** What a message says, with its files by their names. */
const Words = memo(function Words({ text }: { text: string }) {
  const pieces = useMemo(() => messagePieces(text), [text])
  return pieces.map((piece, index) => {
    switch (piece.kind) {
      case 'words':
        return piece.text
      case 'command':
        return (
          <span key={index} data-command="">
            {piece.text}
          </span>
        )
      case 'code':
        return <SentCode key={index} text={piece.text} />
      case 'page':
        return (
          <PageLink key={index} address={piece.address} text={piece.text}>
            {piece.text}
          </PageLink>
        )
      case 'file':
        return <NamedFile key={index} mention={piece.mention} otherwise={piece.text} />
      case 'folder':
        return (
          <span key={index} title={piece.path}>
            <EntryName path={piece.path} />
          </span>
        )
    }
  })
})

/** What the user can do with a message once the pointer is on it, or the keyboard in it, with when they sent it. */
function MessageButtons({
  id,
  text,
  at,
  rewinds,
}: {
  id: string
  text: string
  at: number | undefined
  /** Whether the conversation can be taken back to before it. */
  rewinds: boolean
}) {
  const { chatView } = useMessages()
  const { id: sessionId, tool } = useChatSession()
  const isAtWork = useChatViews((state) => (state.views[sessionId]?.content.turn ?? null) !== null)
  const today = useToday()
  return (
    // In the room there is between a message and what comes after it.
    <div
      className="absolute top-full right-2 z-1 flex h-7 items-center gap-1 pt-0.5 opacity-0 transition-opacity duration-100 group-focus-within/message:opacity-100 group-hover/message:opacity-100"
      data-find-ignore=""
    >
      {at !== undefined && (
        <time
          dateTime={new Date(at).toISOString()}
          className="text-xs whitespace-nowrap text-muted-foreground tabular-nums select-none"
          data-testid="chat-message-time"
        >
          {momentText(at, today)}
        </time>
      )}
      <span className="flex shrink-0">
        {rewinds && (
          <CardButton
            icon={Undo03Icon}
            label={chatView.rewind}
            note={isAtWork ? chatView.rewindStops(getTool(tool).label) : chatView.rewindNote}
            side="bottom"
            onClick={() => rewrite(sessionId, () => rewindChat(sessionId, { id, text }))}
            testId="chat-rewind"
          />
        )}
        <CopyButton text={picturesOf(text).text || text} side="bottom" />
      </span>
    </div>
  )
}

/**
 * A message of the user's, fainter while it is on its way. One in the
 * conversation can be copied, and, where that can go back to before it, taken
 * back to the message box.
 */
export function Message({
  id = null,
  text: message,
  at,
  rewinds = false,
  isSending = false,
  findItem,
}: {
  /** Its id in the conversation, once it is there. */
  id?: string | null
  text: string
  /** When it was sent, where that is known. */
  at?: number
  rewinds?: boolean
  isSending?: boolean
  /** The id of this item in the conversation, for find. */
  findItem?: string
}) {
  const { text, pictures } = useMemo(() => picturesOf(message), [message])
  const { quotes, rest } = useMemo(() => quotesOf(text), [text])
  const { id: sessionId } = useChatSession()
  const { lines, length } = LONG_MESSAGE
  const isLong = rest.length > length || rest.split('\n', lines + 1).length > lines
  return (
    <div
      ref={useArrival('message')}
      className={cn('group/message', MESSAGE_GAPS)}
      data-testid="chat-message"
      data-chat-message={isSending ? 'sending' : 'read'}
      data-find-item={findItem}
    >
      <div className="relative flex flex-col items-end gap-2">
        {pictures.length > 0 && <MessagePictures paths={pictures} className="max-w-[85%]" />}
        <QuotedPassages quotes={quotes} sessionId={sessionId} />
        {rest !== '' && (
          <div
            className={cn(
              'max-w-[85%] min-w-0 overflow-hidden rounded-2xl bg-muted',
              TEXT,
              isSending && 'text-muted-foreground',
            )}
            data-bubble=""
          >
            <div
              className={cn(
                'pl-3.5 wrap-anywhere whitespace-pre-wrap',
                isLong
                  ? [
                      // The color of the bubble lets the page through, which what lies over its text is not to.
                      'overflow-y-auto scrollbar-pr-3.5 fade-y-2 [--fade:color-mix(in_srgb,var(--foreground)_4%,var(--background))]!',
                      LONG_HEIGHT,
                    ]
                  : 'py-2 pr-3.5',
              )}
              data-user-text=""
            >
              <Words text={rest} />
            </div>
          </div>
        )}
        {id !== null && (
          <MessageButtons
            id={id}
            text={message}
            at={at}
            // The agent alone has a picture that was pasted in its terminal.
            rewinds={rewinds && !namesPastedPicture(text)}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Where the message was that the user took the chat back to before: the
 * outline of a bubble, as high as one with a line of text. A click has all of
 * the chat back, and the message in its place again.
 */
export function UndoRewind() {
  const { chatView } = useMessages()
  const { id } = useChatSession()
  return (
    <div
      ref={useArrival('undo-rewind')}
      className={cn('flex justify-end', MESSAGE_GAPS)}
      data-chat-message="gone"
    >
      <button
        type="button"
        className="flex cursor-pointer items-center gap-2 rounded-2xl border border-dashed border-foreground/20 px-3.5 py-[calc(0.5rem-1px)] text-sm/[calc(1.5*var(--content-rem))] text-muted-foreground outline-none hover:border-foreground/40 hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        onClick={() => rewrite(id, () => undoRewind(id))}
        data-testid="chat-undo-rewind"
      >
        <Icon icon={Redo03Icon} className="size-3.5" />
        {chatView.undoRewind}
      </button>
    </div>
  )
}

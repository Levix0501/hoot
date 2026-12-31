import './message.css'
import { Clock01Icon } from '@hugeicons/core-free-icons'
import { memo, useMemo } from 'react'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { fileMention } from '../../lib/file-mentions'
import { messagePieces } from '../../lib/message-pieces'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { useArrival } from './arrivals'
import { NamedFile, PageLink } from './named'
import { MessagePictures } from './pictures'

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
  'has-[+[data-chat-message]]:mb-0 [[data-chat-message]+&]:mt-3',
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
    }
  })
})

/** A message of the user's: fainter while it is on its way, with a clock while it waits for the agent to read it. */
export function Message({
  text: message,
  state,
}: {
  text: string
  /** `null` for one that is in the conversation. */
  state: 'sending' | 'queued' | null
}) {
  const { chatView } = useMessages()
  const { text, pictures } = useMemo(() => picturesOf(message), [message])
  const { lines, length } = LONG_MESSAGE
  const isLong = text.length > length || text.split('\n', lines + 1).length > lines
  return (
    <div
      ref={useArrival('message')}
      className={MESSAGE_GAPS}
      data-testid="chat-message"
      data-state={state ?? undefined}
      data-chat-message={state ?? 'read'}
    >
      <div className="flex flex-col items-end gap-2">
        {pictures.length > 0 && <MessagePictures paths={pictures} className="max-w-[85%]" />}
        <div className="flex max-w-[85%] items-center gap-2">
          {state === 'queued' && (
            <Icon
              icon={Clock01Icon}
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label={chatView.queued}
            />
          )}
          {text !== '' && (
            <div
              className={cn(
                'max-w-full min-w-0 overflow-hidden rounded-2xl bg-muted',
                TEXT,
                state !== null && 'text-muted-foreground',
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
                <Words text={text} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

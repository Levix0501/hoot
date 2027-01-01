import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { showQuoted } from '../../lib/quote-reveal'
import { Icon } from '../icon'

/** The passages a message quotes, each of which a click shows where it was written. */
export function QuotedPassages({
  quotes,
  sessionId,
  onRemove,
  wide = false,
}: {
  quotes: readonly string[]
  /** The session whose conversation a click looks in; none where there is none yet. */
  sessionId?: string
  /** Takes a quote out, where it can still be taken out. */
  onRemove?: (index: number) => void
  /** Whether the quotes take the width of the message box, rather than of a message. */
  wide?: boolean
}) {
  const { chatView } = useMessages()
  if (quotes.length === 0) return null
  return (
    <ul
      className={cn('flex w-full flex-col gap-1', wide ? 'px-3 pt-2.5' : 'max-w-[85%]')}
      data-testid="chat-quotes"
    >
      {quotes.map((quote, index) => (
        <li key={`${index}:${quote}`} className="flex min-w-0 items-start gap-1">
          <button
            type="button"
            className={cn(
              'min-w-0 flex-1 cursor-pointer rounded-lg border-l-2 border-foreground/25 bg-muted/70 px-2.5 py-1.5 text-left text-[0.8125rem]/5 text-muted-foreground outline-none',
              'hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
              'disabled:cursor-default disabled:hover:bg-muted/70 disabled:hover:text-muted-foreground',
            )}
            disabled={sessionId === undefined}
            aria-label={chatView.showQuote}
            onClick={(event) => {
              if (sessionId === undefined) return
              const message = event.currentTarget.closest('[data-chat-message]')
              void showQuoted(sessionId, quote, message)
            }}
            data-testid="chat-quote"
          >
            <span className="line-clamp-3 whitespace-pre-wrap" data-user-text="">
              {quote}
            </span>
          </button>
          {onRemove !== undefined && (
            <button
              type="button"
              className="mt-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={chatView.removeQuote}
              onClick={() => onRemove(index)}
              data-testid="chat-quote-remove"
            >
              <Icon icon={Cancel01Icon} className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

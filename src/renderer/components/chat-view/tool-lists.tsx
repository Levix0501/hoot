import type { FoundPage, Todo } from '../../../shared/chat-view'
import { pageOf } from '../../lib/call-words'
import { useMessages } from '../../lib/messages'
import { onOneLine } from '../../lib/plain-markdown'
import { cn } from '../../lib/utils'
import { SiteIcon, ToPage } from './named'
import { ProseLine, TaskBox } from './prose'

/** What is said on a card where there is nothing to see. */
export function Nothing({ children }: { children: string }) {
  return <p className="px-3 text-xs/5 text-muted-foreground/70">{children}</p>
}

/** How many to-dos before the one being done show with it, as their card opens. */
const BEFORE_NOW = 2

/** What an agent means to do, as the tasks of what it writes. */
export function Todos({ todos }: { todos: readonly Todo[] }) {
  const first = todos.findIndex(({ status }) => status === 'now') - BEFORE_NOW
  return (
    <div className="chat-prose tool-prose px-3" data-user-text="" data-testid="chat-todos">
      <ul>
        {todos.map(({ text, status }, index) => (
          <li
            key={index}
            className={cn(first > 0 && index === first && '[scroll-initial-target:nearest]')}
            data-status={status}
          >
            <TaskBox checked={status === 'now' ? 'mixed' : status === 'done'} />
            <ProseLine text={text} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The pages a search found, which a click opens, each with some of what it says where that is known. */
export function Pages({ pages }: { pages: readonly FoundPage[] }) {
  const { chatView } = useMessages()
  if (pages.length === 0) return <Nothing>{chatView.card.noResults}</Nothing>
  return (
    <ul className="px-1.5 text-[0.8125rem]/5" data-user-text="" data-testid="chat-pages">
      {pages.map(({ title, address, excerpt }) => {
        const page = pageOf(address) ?? address
        return (
          <li key={address}>
            <ToPage
              address={address}
              label={title || address}
              className="block cursor-pointer rounded-md px-1.5 py-1 transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex min-w-0 items-center gap-2">
                <SiteIcon address={address} className="size-3.5" />
                <span className="min-w-0 truncate">{title || page}</span>
                {title !== '' && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {page.split(/[/?]/, 1)[0]}
                  </span>
                )}
              </span>
              {excerpt !== '' && (
                <span className="line-clamp-2 pl-5.5 text-xs/4.5 text-muted-foreground">
                  {onOneLine(excerpt)}
                </span>
              )}
            </ToPage>
          </li>
        )
      })}
    </ul>
  )
}

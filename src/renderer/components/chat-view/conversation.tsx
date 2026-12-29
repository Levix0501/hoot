import { ArrowDown02Icon, Clock01Icon } from '@hugeicons/core-free-icons'
import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ChatViewItem, ChatViewTool } from '../../../shared/chat-view'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { CHAT_READERS } from '../../lib/chat-readers'
import { exchangesOf } from '../../lib/exchanges'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { hasEarlier, showEarlier, type ChatView } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Spinner } from '../ui/spinner'
import { EndKeeper } from './end-keeper'
import { MessageRail } from './message-rail'
import { Notice, Notices } from './notice'
import { MessagePictures } from './pictures'
import { Prose } from './prose'
import { ToolCalls } from './tool-calls'

/** A longer message of the user's shows its start until they ask for all of it. */
const LONG_MESSAGE = { lines: 16, length: 1_600 }

/** How many messages of the user's a conversation has before a rail beside it is of use. */
const RAIL_FROM = 4

/** A message of the user's: fainter while it is on its way, with a clock while it waits for the agent to read it. */
function Message({
  sessionId,
  text: message,
  state,
}: {
  sessionId: string
  text: string
  /** `null` for one that is in the conversation. */
  state: 'sending' | 'queued' | null
}) {
  const { chatView } = useMessages()
  const { text, pictures } = useMemo(() => picturesOf(message), [message])
  const [all, setAll] = useState(false)
  const { lines, length } = LONG_MESSAGE
  const long = !all && (text.length > length || text.split('\n', lines + 1).length > lines)
  return (
    <div
      className="flex items-center justify-end gap-2 not-first:mt-3"
      data-testid="chat-message"
      data-state={state ?? undefined}
      data-chat-message={state === null ? '' : undefined}
    >
      {state === 'queued' && (
        <Icon
          icon={Clock01Icon}
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-label={chatView.queued}
        />
      )}
      <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-2">
        {pictures.length > 0 && <MessagePictures sessionId={sessionId} paths={pictures} />}
        {text !== '' && (
          <div
            className={cn(
              'max-w-full rounded-2xl bg-muted px-3.5 py-2 text-sm leading-6',
              state !== null && 'text-muted-foreground',
            )}
            data-bubble=""
          >
            <div
              className={cn('wrap-anywhere whitespace-pre-wrap', long && 'line-clamp-10')}
              data-user-text=""
            >
              {text}
            </div>
            {long && (
              <button
                type="button"
                className="mt-1 cursor-pointer rounded-sm text-[0.8125rem] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => setAll(true)}
              >
                {chatView.showAll}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** A line across the conversation, with what it says in its middle. */
const DIVIDER =
  'flex w-full items-center gap-3 py-1 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border'

/** Where the agent wrote down in short what came before, to go on from; a click shows what it wrote, where it tells. */
function Compacted({ summary }: { summary: string }) {
  const { chatView } = useMessages()
  if (summary === '') return <p className={DIVIDER}>{chatView.compacted}</p>
  return (
    <Collapsible>
      <CollapsibleTrigger
        className={cn(
          DIVIDER,
          'cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        )}
      >
        {chatView.compacted}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <Prose text={summary} className="max-h-96 overflow-auto rounded-lg border p-3" />
      </CollapsibleContent>
    </Collapsible>
  )
}

function Item({
  sessionId,
  item,
  folder,
}: {
  sessionId: string
  item: ChatViewItem
  folder: string
}) {
  const { chatView } = useMessages()
  switch (item.kind) {
    case 'message':
      return <Message sessionId={sessionId} text={item.text} state={null} />
    case 'prose':
      return <Prose text={item.text} />
    case 'calls':
      return <ToolCalls sessionId={sessionId} calls={item.calls} folder={folder} />
    case 'output':
      return (
        <pre className="chat-code max-h-80" data-user-text="">
          {item.text}
        </pre>
      )
    case 'note':
      return (
        <p className="text-[0.8125rem] text-muted-foreground" data-user-text="">
          {item.text}
        </p>
      )
    case 'notice':
      return <Notice level={item.level} text={item.text} detail={item.detail} />
    case 'stopped':
      return <p className="text-[0.8125rem] text-muted-foreground">{chatView.stopped}</p>
    case 'compacted':
      return <Compacted summary={item.summary} />
  }
}

/** The conversation up to what is being written, which is drawn again far more often than this. */
const Items = memo(function Items({
  sessionId,
  items,
  folder,
}: {
  sessionId: string
  items: readonly ChatViewItem[]
  folder: string
}) {
  return items.map((item) => (
    <Item key={item.id} sessionId={sessionId} item={item} folder={folder} />
  ))
})

/** What the agent is writing now. */
function Answer({ text }: { text: string }) {
  return <Prose text={useDeferredValue(text)} />
}

/**
 * A session's conversation: what was said and done in it so far, what its
 * agent is writing now, and the messages it has yet to read.
 */
export function Conversation({
  sessionId,
  tool,
  view,
  folder,
}: {
  sessionId: string
  tool: ChatViewTool
  view: ChatView
  folder: string
}) {
  const { chatView } = useMessages()
  const { rows, earlier, answer, queued, status, began } = view.content
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const end = useRef<EndKeeper>(null)
  const [away, setAway] = useState(false)
  const items = useMemo(
    () => CHAT_READERS[tool].items(rows ?? [], status !== 'idle'),
    [tool, rows, status],
  )

  const exchanges = useMemo(() => exchangesOf(items), [items])
  const show = useCallback((top: number, smooth: boolean) => end.current?.show(top, smooth), [])

  const loaded = rows !== null
  useLayoutEffect(() => {
    if (!loaded) return
    const keeper = new EndKeeper(sessionId, scroller.current!, content.current!, setAway)
    end.current = keeper
    return () => {
      end.current = null
      keeper.close()
    }
  }, [sessionId, loaded])

  // What the user sends shows, wherever they are in it.
  const sent = view.sending.at(-1)?.id
  useLayoutEffect(() => {
    if (sent !== undefined) end.current?.toEnd()
  }, [sent])

  return (
    // What scrolls out under the message box fades out over it.
    <div className="@container/conversation relative min-h-0 flex-1 after:pointer-events-none after:absolute after:inset-x-5 after:bottom-0 after:h-5 after:bg-linear-to-t after:from-background">
      <div
        ref={scroller}
        className="size-full overflow-y-auto scrollbar-gutter-both"
        onScroll={() => end.current?.scrolled()}
        onWheel={(event) => {
          if (event.deltaY < 0 && scroller.current!.scrollTop > 0) end.current?.leave()
        }}
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('button'))
            end.current?.clicked()
        }}
        data-chat-scroller=""
        data-testid="chat-scroller"
      >
        <div
          ref={content}
          className="mx-auto flex w-full max-w-187 flex-col gap-3 px-2.5 pt-5 pb-6"
          data-testid="chat-conversation"
        >
          {hasEarlier(view) && (
            <Button
              size="sm"
              variant="ghost"
              // Not what the browser keeps in place as the rows come in below it.
              className="self-center text-muted-foreground [overflow-anchor:none]"
              onClick={() => {
                // At the very top, the browser keeps nothing in place.
                if (scroller.current!.scrollTop < 1) scroller.current!.scrollTop = 1
                showEarlier(sessionId)
              }}
              data-testid="chat-earlier"
            >
              {chatView.showEarlier}
            </Button>
          )}
          {loaded && !earlier && began.length > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="chat-began">
              <Notices notices={began} />
            </div>
          )}
          <Items sessionId={sessionId} items={items} folder={folder} />
          {answer !== null && <Answer key={answer.id} text={answer.text} />}
          {status === 'busy' && <Spinner className="mt-1 size-4 text-muted-foreground" />}
          {queued.map((text, index) => (
            <Message key={index} sessionId={sessionId} text={text} state="queued" />
          ))}
          {view.sending.map(({ id, text }) => (
            <Message key={`sending:${id}`} sessionId={sessionId} text={text} state="sending" />
          ))}
        </div>
      </div>
      {exchanges.length >= RAIL_FROM && (
        <MessageRail
          exchanges={exchanges}
          writing={answer?.text ?? null}
          view={scroller}
          onShow={show}
        />
      )}
      {away && (
        <Button
          size="icon-sm"
          variant="outline"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md active:not-aria-[haspopup]:translate-y-0 dark:bg-popover dark:hover:bg-popover"
          aria-label={chatView.toLatest}
          onClick={() => end.current?.toEnd()}
          data-testid="chat-to-latest"
        >
          <Icon icon={ArrowDown02Icon} />
        </Button>
      )}
    </div>
  )
}

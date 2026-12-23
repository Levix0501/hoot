import { ArrowUpIcon, BotIcon, ChevronDownIcon, SquareIcon, SquarePenIcon } from 'lucide-react'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { agentTitleText } from '../../../shared/agent-models'
import { agentsChecking } from '../../../shared/chats'
import { messages } from '../../../shared/i18n/messages'
import type { ChatActivity } from '../../../shared/issue-chat'
import { agentName } from '../../../shared/providers'
import { useAgentTitle } from '../../lib/agent-title'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import {
  chatWriter,
  useIssueChat,
  writerAgents,
  type ChatCard,
  type ChatEntry,
} from '../../store/issue-chat-store'
import { AgentTitleColumns, AgentTitleInline } from '../agent-title'
import { AgentIcon } from '../provider-icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { IssueCard } from './chat-card'
import {
  AttachButton,
  ChatBoxFrame,
  focusChat,
  Fold,
  isEnter,
  ProjectTray,
  Shot,
} from './chat-parts'
import { ManualIssue } from './manual-issue'
import { useFollowWayInUse, useWayInUse } from './ways'

/** What the agent says, shown with notra-editor, which is loaded the first time it shows. */
const ChatProse = lazy(() => import('./chat-prose'))

/** The column the conversation and its box share. */
const COLUMN = 'mx-auto w-full max-w-[46rem] px-8 @max-[30rem]/chat:px-5'

/**
 * Scrolls the conversation to its end and notes where that left it in
 * `scrolledTo`. The scroll event that follows tells nothing of where the
 * user wants the conversation: it comes a frame later, once what grew in
 * the meantime, such as a description shown or a picture loaded, has left
 * that place short of the end.
 */
function scrollToEnd(element: HTMLElement, scrolledTo: { current: number | null }): void {
  element.scrollTop = element.scrollHeight
  scrolledTo.current = element.scrollTop
}

/** What the user said, with what they attached to it. */
function Said({ entry }: { entry: Extract<ChatEntry, { kind: 'you' }> }) {
  return (
    <div className="flex flex-col items-end gap-2" data-testid="chat-said">
      {entry.media.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          {entry.media.map((media) => (
            <Shot key={media.id} media={media} className="size-20 rounded-xl" />
          ))}
        </div>
      )}
      <p
        className="max-w-[85%] rounded-[18px] bg-secondary px-3.5 py-2 text-sm/[1.5] [overflow-wrap:anywhere] whitespace-pre-wrap"
        data-user-text=""
      >
        {entry.text}
      </p>
    </div>
  )
}

/** Why the agent could not answer, with a way to say the same again. */
function Failed({ text, last }: { text: string; last: boolean }) {
  const t = useMessages()
  return (
    <div className="flex items-start gap-3 text-sm/[1.5]" data-testid="chat-error">
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere] text-destructive">{text}</p>
      {last && (
        <Button
          variant="outline"
          size="xs"
          className="mt-px shrink-0"
          onClick={() => {
            useIssueChat.getState().retry()
            focusChat()
          }}
          data-testid="chat-retry"
        >
          {t.tasks.retry}
        </Button>
      )}
    </div>
  )
}

/** What the agent is doing, in a few words. */
function activityText(activity: ChatActivity): string {
  const t = messages()
  switch (activity.kind) {
    case 'thinking':
      return t.tasks.thinking
    case 'writing':
      return t.tasks.writing
    case 'retrying':
      return activity.message === ''
        ? t.tasks.tryingAgain
        : t.tasks.tryingAgainAfter(activity.message)
    case 'tool':
      if (activity.tool === 'read') return t.tasks.reading(activity.target)
      if (activity.tool === 'grep') return t.tasks.searchingFor(activity.target)
      if (activity.tool === 'glob') return t.tasks.lookingFor(activity.target)
      if (activity.tool === 'list') {
        return activity.target === '' ? t.tasks.listingFiles : t.tasks.listing(activity.target)
      }
      if (activity.tool === 'run') return t.tasks.running(activity.target)
      return activity.target === '' ? activity.tool : `${activity.tool} ${activity.target}`
  }
}

const elapsed = (secs: number): string => {
  const { minutes, seconds } = messages().tasks
  return secs < 60 ? seconds(secs) : minutes(Math.floor(secs / 60), secs % 60)
}

/** What the agent is doing right now, and for how long it has been at it. */
function Working({ work }: { work: { activity: ChatActivity; since: number } }) {
  const t = useMessages()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const say = activityText(work.activity)
  const secs = Math.max(0, Math.floor((now - work.since) / 1000))
  return (
    <div
      className="flex items-center gap-2.5 text-sm text-muted-foreground"
      data-testid="chat-activity"
    >
      <Spinner className="size-3.5" />
      <span key={say} className="min-w-0 animate-in truncate duration-300 fade-in-0">
        {t.tasks.ongoing(say)}
      </span>
      {secs >= 5 && (
        <span className="shrink-0 text-muted-foreground/60 tabular-nums">{elapsed(secs)}</span>
      )}
    </div>
  )
}

/**
 * The agent that writes the issues, picked among the agents set up on the
 * Agents page; without any, the menu opens that page.
 */
function WriterChip({ finalFocus }: { finalFocus: RefObject<HTMLTextAreaElement | null> }) {
  const t = useMessages()
  const picked = useIssueChat((state) => state.writer)
  const tools = useAppStore((state) => state.tools)
  const providers = useAppStore((state) => state.providers)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const showSettings = useAppStore((state) => state.showSettings)
  const titleOf = useAgentTitle()
  const app = { tools, providers, launchSettings }
  const agents = writerAgents(app)
  const writer = chatWriter(picked, app)
  const writerName = writer === null || providers === null ? '' : agentName(writer, providers)
  const writerTitle = writer === null ? null : titleOf(writer)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 shrink rounded-full font-normal text-muted-foreground"
            aria-label={
              writerTitle === null
                ? t.common.agent
                : t.common.agentIs(agentTitleText(writerTitle, writerName))
            }
            data-testid="chat-writer"
            data-agent={writer?.id ?? ''}
          />
        }
      >
        {writer === null || providers === null || writerTitle === null ? (
          <>
            <BotIcon className="shrink-0" />
            <span className="truncate">{t.common.agent}</span>
          </>
        ) : (
          <>
            <AgentIcon
              toolId={writer.harness}
              providerId={writer.providerId}
              className="size-3.5 shrink-0"
            />
            <AgentTitleInline {...writerTitle} fallback={writerName} />
          </>
        )}
        <ChevronDownIcon className="shrink-0 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-56" finalFocus={finalFocus}>
        {agentsChecking(tools, providers) || providers === null ? (
          <DropdownMenuItem disabled data-testid="chat-writers-checking">
            {t.common.checking}
          </DropdownMenuItem>
        ) : agents.length === 0 ? (
          <DropdownMenuItem onClick={() => showSettings('agents')} data-testid="chat-writers-setup">
            {t.common.setUpAgent}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup
            value={writer?.id ?? null}
            onValueChange={(id) => useIssueChat.getState().setWriter(String(id))}
          >
            {agents.map((agent) => (
              <DropdownMenuRadioItem
                key={agent.id}
                value={agent.id}
                closeOnClick
                data-testid="chat-writer-option"
                data-agent={agent.id}
              >
                <AgentIcon
                  toolId={agent.harness}
                  providerId={agent.providerId}
                  className="size-4"
                />
                <AgentTitleColumns {...titleOf(agent)} fallback={agentName(agent, providers)} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Where the user says what needs doing: a sentence or a page, with pictures,
 * videos, other files and folders pasted in, dropped on the page or picked
 * with the paperclip, to the agent and about the project in the tray over
 * it. Enter says it; Shift+Enter breaks the line. With `folded`, it keeps
 * its field's first line, and the row under it goes. It takes the keyboard
 * as the page shows during a conversation.
 */
function ChatBox({ folded }: { folded: boolean }) {
  const t = useMessages()
  const text = useIssueChat((state) => state.text)
  const field = useRef<HTMLTextAreaElement>(null)
  const busy = useIssueChat((state) => state.work !== null)
  const talking = useIssueChat((state) => state.entries.length > 0 || state.work !== null)
  // While an issue is being talked about, what is said changes it.
  const draft = useIssueChat((state) =>
    state.cards.find((card) => card.id === state.active && card.stage === 'draft'),
  )
  const empty = text.trim() === ''

  const say = () => {
    if (!empty && !busy) void useIssueChat.getState().send()
  }

  return (
    <ChatBoxFrame field={field} testId="chat-box">
      <textarea
        ref={field}
        rows={1}
        value={text}
        onChange={(event) => useIssueChat.getState().setText(event.target.value)}
        onKeyDown={(event) => {
          if (!isEnter(event) || event.shiftKey) return
          event.preventDefault()
          say()
        }}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          if (files.length === 0) return
          event.preventDefault()
          void useIssueChat.getState().attach(files)
        }}
        placeholder={draft ? t.tasks.whatShouldChange : t.tasks.whatNeedsDoing}
        aria-label={draft ? t.tasks.whatShouldChange : t.tasks.whatNeedsDoing}
        autoFocus={talking}
        spellCheck={false}
        className={cn(
          'block field-sizing-content min-h-11 w-full resize-none bg-transparent px-4 text-sm/5 transition-[padding] duration-200 outline-none placeholder:text-muted-foreground',
          // In full, 98px tall with the row under it while it is empty.
          folded ? 'max-h-11 overflow-hidden py-3' : 'max-h-52 min-h-15.5 pt-3.5 pb-2',
        )}
        data-testid="chat-composer"
      />
      <Fold open={!folded}>
        <div className="flex items-center gap-0.5 px-2 pb-2">
          <AttachButton />
          <WriterChip finalFocus={field} />
          <div className="flex-1" />
          {busy ? (
            <Button
              size="icon-sm"
              className="shrink-0 rounded-full"
              // The field keeps the keyboard.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => useIssueChat.getState().stop()}
              aria-label={t.tasks.stop}
              data-testid="chat-stop"
            >
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button
              size="icon-sm"
              className="shrink-0 rounded-full"
              disabled={empty}
              // The field keeps the keyboard.
              onMouseDown={(event) => event.preventDefault()}
              onClick={say}
              aria-label={t.tasks.send}
              data-testid="chat-send"
            >
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </Fold>
    </ChatBoxFrame>
  )
}

/** A turn of the conversation, as it shows. */
function Turn({ entry, cards, last }: { entry: ChatEntry; cards: ChatCard[]; last: boolean }) {
  if (entry.kind === 'you') return <Said entry={entry} />
  if (entry.kind === 'agent') {
    return (
      <Suspense fallback={<p className="text-sm whitespace-pre-wrap">{entry.text}</p>}>
        <ChatProse markdown={entry.text} />
      </Suspense>
    )
  }
  if (entry.kind === 'error') return <Failed text={entry.text} last={last} />
  const card = cards.find((candidate) => candidate.id === entry.id)
  return card === undefined ? null : <IssueCard card={card} />
}

/**
 * The Tasks page's chat (see `useIssueChat`), under the page's part of the
 * window's top row: the issue written by hand at the top (see
 * `ManualIssue`), and the agent's box at the foot, with the tray of its
 * project over it. Both show in full until one is used; the other then
 * folds down to its first line (see `useWayInUse`). Once something was said
 * to the agent, the conversation shows in place of the issue written by
 * hand, and the row has the button that starts a new one, which brings the
 * issue back. `inset` keeps the row's content clear of the navigation while
 * the sidebar is collapsed; `top` is what the row holds at its end.
 */
export function IssueChat({
  inset,
  top,
  className,
}: {
  inset: number | undefined
  top?: ReactNode
  className?: string
}) {
  const t = useMessages()
  const entries = useIssueChat((state) => state.entries)
  const cards = useIssueChat((state) => state.cards)
  const work = useIssueChat((state) => state.work)
  const picked = useIssueChat((state) => state.writer)
  // The conversation shows once something was said.
  const talking = entries.length > 0 || work !== null
  useFollowWayInUse()
  const inUse = useWayInUse()
  // The agent's box keeps its field's line while the issue written by hand is in use.
  const folded = !talking && inUse === 'manual'
  const thread = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  // Whether the end of the conversation is in view.
  const atEnd = useRef(true)
  // Where the conversation was last scrolled to its end (see `scrollToEnd`).
  const scrolledTo = useRef<number | null>(null)
  const lastSaid = entries.at(-1)?.key
  // What was said last comes into view, also as the conversation shows again.
  useLayoutEffect(() => {
    const element = thread.current
    if (!talking || element === null || lastSaid === undefined) return
    scrollToEnd(element, scrolledTo)
    atEnd.current = true
  }, [lastSaid, talking])
  // While the end of the conversation is in view, it stays in view as what
  // is being done changes, as a card grows while it is written in, and as
  // the box below grows.
  useEffect(() => {
    const element = thread.current
    const content = column.current
    if (!talking || element === null || content === null) return
    const observer = new ResizeObserver(() => {
      if (atEnd.current) scrollToEnd(element, scrolledTo)
    })
    observer.observe(element)
    observer.observe(content)
    return () => observer.disconnect()
  }, [talking])
  // The writer's OpenCode starts as the page shows, so that the first turn
  // need not wait for it; the other agents start with each turn.
  const writerHarness = useAppStore((state) => chatWriter(picked, state)?.harness ?? null)
  useEffect(() => {
    if (writerHarness === 'opencode') api.warmIssueChat()
  }, [writerHarness])
  return (
    <section
      className={cn('@container/chat flex min-h-0 min-w-0 flex-1 flex-col', className)}
      aria-label={t.tasks.chat}
      data-testid="issue-chat"
    >
      <header
        className="flex h-11.5 shrink-0 items-center gap-2 pr-2.5 pl-4 text-sm transition-[padding] duration-200 ease-linear [app-region:drag] @max-[860px]/tasks:pr-[calc(--spacing(2.5)+var(--window-controls-width))]"
        style={{ paddingLeft: inset }}
        data-testid="tasks-top-row"
      >
        <div className="min-w-2 flex-1" />
        {talking && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 [app-region:no-drag]"
                  // Both ways show in full again, the issue written by hand back at the top.
                  onClick={() => useIssueChat.getState().newConversation()}
                  aria-label={t.tasks.newConversation}
                  data-testid="chat-new"
                />
              }
            >
              <SquarePenIcon />
            </TooltipTrigger>
            <TooltipContent side="left">{t.tasks.newConversation}</TooltipContent>
          </Tooltip>
        )}
        {top}
      </header>
      {talking ? (
        <div
          ref={thread}
          className="min-h-0 flex-1 overflow-y-auto"
          onScroll={(event) => {
            const element = event.currentTarget
            // Its own scroll to the end, which what grew since may have left short of it.
            if (element.scrollTop === scrolledTo.current) return
            scrolledTo.current = null
            atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32
          }}
          data-way="agent"
          data-testid="chat-thread"
        >
          <div
            ref={column}
            // While it is short, it sits at its foot, next to the box.
            className={cn(COLUMN, 'flex min-h-full flex-col justify-end gap-4 pt-3 pb-6')}
          >
            {entries.map((entry, index) => (
              <Turn
                key={entry.key}
                entry={entry}
                cards={cards}
                last={index === entries.length - 1 && work === null}
              />
            ))}
            {work !== null && <Working work={work} />}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="manual-scroll">
          <div className={cn(COLUMN, 'pt-1 pb-4')}>
            <ManualIssue folded={inUse === 'agent'} />
          </div>
        </div>
      )}
      <div className={cn(COLUMN, 'shrink-0 pt-1 pb-5')} data-way="agent">
        <Fold
          open={!folded}
          // Its foot goes under the box, which hides its corners.
          className={cn('transition-[grid-template-rows,opacity,margin]', !folded && '-mb-5')}
        >
          <ProjectTray />
        </Fold>
        <ChatBox folded={folded} />
      </div>
    </section>
  )
}

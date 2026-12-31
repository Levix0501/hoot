import { ArrowDown02Icon, Clock01Icon } from '@hugeicons/core-free-icons'
import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewStatus,
  ChatViewTool,
  PlanMode,
} from '../../../shared/chat-view'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { callWords } from '../../lib/call-words'
import {
  askedAs,
  askedId,
  CHAT_READERS,
  keptQuestions,
  thoughtItems,
  writtenItems,
  type Asked,
} from '../../lib/chat-readers'
import { exchangesOf } from '../../lib/exchanges'
import { useMessages } from '../../lib/messages'
import { planVersions, type PlanVersion } from '../../lib/plan-changes'
import { doingOf, endsInWords, withSteps, type ShownItem } from '../../lib/steps'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import {
  answerChat,
  editPlan,
  hasEarlier,
  showEarlier,
  type ChatView,
  type SendingMessage,
} from '../../store/chat-view-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Activity, Ended, type TurnEnd } from './activity'
import { Arrivals, useArrival, useUnrolling } from './arrivals'
import { Approval } from './ask-card'
import { CARD_FRAME, CARD_HEIGHT, CardScroll, UNFOLDS } from './card'
import type { AskAnswer } from './choices'
import { EndKeeper } from './end-keeper'
import { MessageRail } from './message-rail'
import { Notice, Notices } from './notice'
import { MessagePictures } from './pictures'
import { Plan } from './plan'
import type { PlanAsk } from './plan-reply'
import { Prose } from './prose'
import { Questions, type QuestionsAsk } from './questions'
import { Steps } from './steps'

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

/** How many messages of the user's a conversation has before a rail beside it is of use. */
const RAIL_FROM = 4

/** A message of the user's: fainter while it is on its way, with a clock while it waits for the agent to read it. */
function Message({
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
      className={cn('flex items-center justify-end gap-2', MESSAGE_GAPS)}
      data-testid="chat-message"
      data-state={state ?? undefined}
      data-chat-message={state ?? 'read'}
    >
      {state === 'queued' && (
        <Icon
          icon={Clock01Icon}
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-label={chatView.queued}
        />
      )}
      <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-2">
        {pictures.length > 0 && <MessagePictures paths={pictures} />}
        {text !== '' && (
          <div
            className={cn(
              'max-w-full overflow-hidden rounded-2xl bg-muted font-content text-(length:--content-font-size)/[calc(1.5*var(--content-rem))]',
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
              {text}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** Messages on their way into the conversation. */
function Sending({ messages }: { messages: readonly SendingMessage[] }) {
  return messages.map(({ id, text }) => <Message key={id} text={text} state="sending" />)
}

/** A line across the conversation, with what it says in its middle. */
const DIVIDER =
  'flex w-full items-center gap-3 py-1 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border'

/** Where the agent wrote down in short what came before, to go on from; a click shows what it wrote, where it tells. */
function Compacted({ summary }: { summary: string }) {
  const { chatView } = useMessages()
  const arrives = useArrival('compacted')
  if (summary === '') {
    return (
      <p ref={arrives} className={DIVIDER}>
        {chatView.compacted}
      </p>
    )
  }
  return (
    <Collapsible ref={arrives}>
      <CollapsibleTrigger
        className={cn(
          DIVIDER,
          'cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        )}
      >
        {chatView.compacted}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <div className={CARD_FRAME}>
          <CardScroll className="before:h-2.5">
            <Prose text={summary} className="px-3" />
          </CardScroll>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** What the agent heard of something in the background, on one line: what became of it and what it was, or what it told. */
function Background({
  item: { state, call, text },
  folder,
}: {
  item: Extract<ShownItem, { kind: 'background' }>
  folder: string
}) {
  const { chatView } = useMessages()
  const { verb, what, isCode } =
    call === null
      ? { verb: null, what: text.replace(/\s+/g, ' '), isCode: true }
      : callWords(call, folder)
  return (
    <p
      ref={useArrival('background')}
      className="truncate text-[0.8125rem] text-muted-foreground"
      data-testid="chat-background"
    >
      <span className={cn(state === 'failed' && TEXT_COLORS.destructive)}>
        {chatView.background[state]}
      </span>
      {what !== '' && ' · '}
      {verb === 'agent' && `${chatView.subagent} `}
      <span className={cn(isCode && 'font-mono text-xs')} data-user-text="">
        {what}
      </span>
    </p>
  )
}

/** What the agent wrote, or has so far, while it is `writing`. */
function Written({ text: latest, writing }: { text: string; writing?: boolean }) {
  const text = useDeferredValue(latest)
  return (
    <div ref={useUnrolling('prose', text)} data-chat-apart="">
      <Prose text={text} writing={writing} />
    </div>
  )
}

/** What a command of the user's printed. */
function Output({ text }: { text: string }) {
  return (
    <pre
      ref={useArrival('output')}
      className={cn('chat-code fade-y-2.5', CARD_HEIGHT)}
      data-user-text=""
    >
      {text}
    </pre>
  )
}

/** What the agent's tool says to the user. */
function Note({ text }: { text: string }) {
  return (
    <p
      ref={useArrival('note')}
      className="text-[0.8125rem] text-muted-foreground"
      data-user-text=""
    >
      {text}
    </p>
  )
}

/** The plan the user is asked about. */
interface AskedPlan extends PlanAsk {
  /** Its place in the conversation, by the id of the item. */
  id: string
}

/** A plan of the agent's, once it says something. */
function PlanItem({
  id,
  text,
  approved,
  mode,
  version,
  writing = false,
  over,
  asked,
}: {
  id: string
  text: string
  approved: boolean
  /** What the agent went on to do without asking, once it was approved. */
  mode?: PlanMode
  /** Which version of a plan it is, where it is not the first. */
  version?: PlanVersion
  /** Whether the agent still writes it. */
  writing?: boolean
  /** Whether the user said something after it. */
  over: boolean
  asked: AskedPlan | null
}) {
  const asks = asked?.id === id
  /** What the user made of it, which the agent has only once they approved it. */
  const [edited, setEdited] = useState<string>()
  if (asks && asked.card.edited !== edited) setEdited(asked.card.edited)
  const written = text === '' && asks ? (asked.card.plan ?? '') : text
  const plan = approved ? written : (edited ?? written)
  if (plan === '') return null
  return (
    <Plan
      text={plan}
      before={plan === written ? version?.before : written}
      approved={approved}
      mode={mode}
      version={version?.number}
      writing={writing}
      over={over}
      ask={asks ? asked : null}
    />
  )
}

/** The questions the user is asked, where they are a part of the conversation. */
interface AskedQuestions extends QuestionsAsk {
  /** Their place in it, by the id of the item. */
  item: string
}

/**
 * What the agent asks that leaves nothing in the conversation, at the end of
 * that: to allow something, or to pick one of what the session itself goes
 * by. It folds away once that is answered.
 */
function AskedAside({
  asked,
  answers,
  onAnswer,
}: {
  /** `null` once it is answered. */
  asked: Asked | null
  answers: RefObject<AskAnswer | null>
  onAnswer: (ask: number, answer: ChatViewAnswer) => void
}) {
  /** The last there was, which is in sight as it folds away. */
  const [shown, setShown] = useState(asked)
  if (asked !== null && asked !== shown) setShown(asked)
  if (shown === null) return null
  const { ask, card } = shown
  const isAsked = asked !== null
  return (
    <Collapsible
      key={ask.id}
      open={isAsked}
      className={cn(
        // What is left of it takes no room, and has none above it.
        'transition-[margin] duration-320 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
        !isAsked && '-mt-3',
      )}
      inert={!isAsked}
      data-chat-apart={isAsked ? '' : undefined}
    >
      <CollapsibleContent className={UNFOLDS}>
        {card.kind === 'approval' && (
          <Approval
            ref={isAsked ? answers : undefined}
            card={card}
            isAsked={isAsked}
            agent={ask.agent}
            onAnswer={(answer) => onAnswer(ask.id, answer)}
          />
        )}
        {card.kind === 'questions' && (
          <Questions
            questions={card.questions}
            answers={null}
            over={false}
            passes
            ask={
              isAsked
                ? {
                    id: ask.id,
                    answers,
                    onAnswer: (given) => onAnswer(ask.id, answerOf(card.questions, given)),
                  }
                : null
            }
          />
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The answer to questions, as the agent takes it, without those that have none; `null` for none to any. */
function answerOf(
  questions: readonly { question: string }[],
  given: readonly string[] | null,
): ChatViewAnswer {
  if (given === null) return { allow: false }
  const answers = questions.flatMap(({ question }, index) =>
    given[index] === '' ? [] : [[question, given[index]!]],
  )
  return { allow: true, answers: Object.fromEntries(answers) }
}

const Item = memo(function Item({
  item,
  folder,
  status,
  since,
}: {
  item: Exclude<ShownItem, { kind: 'plan' | 'questions' }>
  folder: string
  /** What the agent does while this is the last thing it did; `idle` once it is not. */
  status: ChatViewStatus
  since: number | null
}) {
  switch (item.kind) {
    case 'message':
      return <Message text={item.text} state={null} />
    case 'prose':
      return <Written text={item.text} />
    case 'steps':
      return <Steps steps={item.steps} folder={folder} status={status} since={since} />
    case 'output':
      return <Output text={item.text} />
    case 'note':
      return <Note text={item.text} />
    case 'background':
      return <Background item={item} folder={folder} />
    case 'notice':
      return <Notice level={item.level} text={item.text} detail={item.detail} />
    case 'ended':
    case 'stopped':
      return <Ended end={item} />
    case 'compacted':
      return <Compacted summary={item.summary} />
  }
})

/** The conversation up to the answer that is being written, which is drawn again far more often than this. */
const Items = memo(function Items({
  items,
  folder,
  status,
  since,
  versions,
  plan,
  questions,
  goesOn,
  elsewhere,
  sends,
}: {
  items: readonly ShownItem[]
  folder: string
  /** What the agent does at the end of them. */
  status: ChatViewStatus
  /** Since when it does that; `null` where that is not known. */
  since: number | null
  versions: ReadonlyMap<string, PlanVersion>
  plan: AskedPlan | null
  questions: AskedQuestions | null
  /** Whether the agent is at anything. */
  goesOn: boolean
  /** Whether it waits for the user in its terminal alone. */
  elsewhere: boolean
  /** Whether a message of the user's is on its way that comes after them. */
  sends: boolean
}) {
  const said = sends ? items.length : items.findLastIndex(({ kind }) => kind === 'message')
  return items.map((item, index) => {
    const isOver = index < said
    switch (item.kind) {
      case 'plan':
        return (
          <PlanItem
            key={item.id}
            {...item}
            version={versions.get(item.id)}
            over={isOver}
            asked={plan}
          />
        )
      case 'questions':
        return (
          <Questions
            key={item.id}
            questions={item.questions}
            answers={item.answers}
            over={isOver || !goesOn}
            elsewhere={elsewhere}
            ask={questions?.item === item.id ? questions : null}
          />
        )
      default:
        return (
          <Item
            key={item.id}
            item={item}
            folder={folder}
            status={index === items.length - 1 ? status : 'idle'}
            since={since}
          />
        )
    }
  })
})

/** Whether an item tells how a turn ended. */
function isEnd(item: ShownItem | undefined): item is TurnEnd {
  return item?.kind === 'ended' || item?.kind === 'stopped'
}

/** Whether what an agent asks is a question, rather than to allow something. */
function asksQuestion(tool: ChatViewTool, ask: ChatViewAsk): boolean {
  return CHAT_READERS[tool].askCard?.(ask).kind === 'questions'
}

/** The way back to the end of a conversation, while that is out of sight, which says what the user is waited for there, if they are. */
function ToLatest({ asks, onClick }: { asks: string | null; onClick: () => void }) {
  const { chatView } = useMessages()
  return (
    <Button
      ref={useArrival('to-latest')}
      size={asks === null ? 'icon-sm' : 'sm'}
      variant="outline"
      className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md active:not-aria-[haspopup]:translate-y-0 dark:bg-popover dark:hover:bg-popover"
      aria-label={asks === null ? chatView.toLatest : undefined}
      onClick={onClick}
      data-testid="chat-to-latest"
    >
      {asks}
      <Icon icon={ArrowDown02Icon} />
    </Button>
  )
}

/** Whether something in `view`, at `place`, scrolls up by itself before that does. */
function scrollsUpIn(view: Element, place: EventTarget): boolean {
  let at = place instanceof Element ? place : null
  while (at !== null && at !== view && at.scrollTop === 0) at = at.parentElement
  return at !== null && at !== view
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
  asked,
  waitsElsewhere,
  answers,
}: {
  sessionId: string
  tool: ChatViewTool
  view: ChatView
  folder: string
  /** What the agent asks, if anything. */
  asked: Asked | null
  /** Whether it waits for the user in its terminal alone. */
  waitsElsewhere: boolean
  /** Has the answer to that given from the keyboard. */
  answers: RefObject<AskAnswer | null>
}) {
  const { chatView } = useMessages()
  const { rows, earlier, thought, answer, calls, queued, began } = view.content
  const { status, turn, compacting, since } = view.content
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const end = useRef<EndKeeper>(null)
  const [away, setAway] = useState(false)
  /** The first row there was as the user asked for those before it, which are in their places as they come. */
  const [older, setOlder] = useState<string | null>(null)
  const reader = CHAT_READERS[tool]
  const isBusy = status !== 'idle'
  const items = useMemo(() => reader.items(rows ?? [], isBusy), [reader, rows, isBusy])
  const shown = useMemo(() => withSteps([], items), [items])
  const versions = useMemo(() => planVersions(items), [items])

  const last = shown.at(-1)
  /** How the last turn ended, while nothing comes after it: that shows where what the agent did then shows. */
  const ending = !isBusy && view.sending.length === 0 && isEnd(last) ? last : null
  const isAnswering = answer !== null
  /** The calls it writes after its answer, where that is not in the conversation yet, come below it. */
  const [before, after] = useMemo(() => {
    const written = writtenItems(tool, calls)
    const thinks = withSteps(ending === null ? shown : shown.slice(0, -1), thoughtItems(thought))
    return isAnswering ? [thinks, withSteps([], written)] : [withSteps(thinks, written), []]
  }, [tool, shown, ending, thought, calls, isAnswering])
  /** Outside of a turn, it is its tasks that go on; what it sums up is over. */
  const atSteps = turn === null || compacting ? 'idle' : status
  const latest = (after.length > 0 ? after : before).at(-1)
  const doing = doingOf(view.content, latest, folder, (ask) => asksQuestion(tool, ask))
  const exchanges = useMemo(() => exchangesOf(items), [items])
  const plan = useMemo(() => askedAs(asked, 'plan'), [asked])
  /** The last plan, unless the user said something since. */
  const latestPlan = [...before, ...after].findLast(
    ({ kind }) => kind === 'plan' || kind === 'message',
  )
  /** One that is not in the conversation, as a subagent's is, comes at its end. */
  const isInIt = plan?.ask.agent === null && latestPlan?.kind === 'plan' && !latestPlan.approved
  const planId = isInIt ? latestPlan.id : `plan:${plan?.ask.id}`
  const { offered } = view.content
  const askedPlan = useMemo(
    (): AskedPlan | null =>
      plan === null
        ? null
        : {
            id: planId,
            card: plan.card,
            modes: offered.length > 0 ? offered : plan.card.modes,
            answers,
            onAnswer: (allow, mode) =>
              answerChat(sessionId, plan.ask.id, allow ? { allow, mode } : { allow }),
            onEdit: (text) => editPlan(sessionId, plan.ask.id, text),
          },
    [sessionId, plan, planId, offered, answers],
  )
  /** The questions that are to stay in the conversation; those that it does not have come at its end. */
  const questions = useMemo(() => {
    const own = askedAs(asked, 'questions')
    return own?.card.passes ? null : own
  }, [asked])
  /** Where they are in it, if the agent keeps them itself. */
  const keptAs = useMemo(() => {
    if (questions === null) return null
    const open = [...before, ...after].filter(
      (item) => item.kind === 'questions' && item.answers === null,
    )
    return keptQuestions(open, questions.card.questions)
  }, [questions, before, after])
  const [listed, listedAfter] = useMemo((): [readonly ShownItem[], readonly ShownItem[]] => {
    if (questions === null || keptAs !== null) return [before, after]
    const { ask, card } = questions
    const item: ShownItem = {
      kind: 'questions',
      id: askedId(ask),
      questions: card.questions,
      answers: null,
    }
    return isAnswering ? [before, [...after, item]] : [[...before, item], after]
  }, [questions, keptAs, before, after, isAnswering])
  const askedQuestions = useMemo((): AskedQuestions | null => {
    if (questions === null) return null
    const { ask, card } = questions
    return {
      id: ask.id,
      item: keptAs ?? askedId(ask),
      answers,
      onAnswer: (given) => answerChat(sessionId, ask.id, answerOf(card.questions, given)),
    }
  }, [sessionId, questions, keptAs, answers])
  const aside = plan === null && questions === null ? asked : null
  const sends = view.sending.length > 0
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
    <Arrivals ready={loaded && rows[0]?.id !== older}>
      <div className="@container/conversation relative min-h-0 flex-1 fade-y-4 before:hidden after:absolute after:inset-x-5">
        <div
          ref={scroller}
          // What stays at its top, as the line of the calls that are open does, stays under the marks beside it.
          className="isolate size-full scroll-py-5 overflow-y-auto scrollbar-gutter-both"
          onScroll={() => end.current?.scrolled()}
          onWheel={(event) => {
            const { currentTarget, target, deltaY } = event
            if (deltaY >= 0 || currentTarget.scrollTop === 0) return
            if (!scrollsUpIn(currentTarget, target)) end.current?.leave()
          }}
          onClickCapture={(event) => {
            const button = event.target instanceof Element && event.target.closest('button')
            // What answers the agent changes what it asks, whose end is to stay in sight.
            if (button && !button.closest('[data-chat-asks]')) end.current?.clicked(button)
          }}
          data-chat-scroller=""
          data-testid="chat-scroller"
        >
          <div
            ref={content}
            className={cn(
              // The line of the steps that are open, which stays at the top, lies over what fades out there.
              'mx-auto flex w-full max-w-187 flex-col gap-3 px-2.5 pb-[calc(2*var(--content-rem))] fade-y-5 before:-mx-2.5 before:-mb-3 after:hidden',
              // Text and cards are further from each other than from a line about what the agent does.
              '[&>[data-chat-apart]+[data-chat-apart]]:mt-[calc(var(--content-rem)-0.75rem)]',
            )}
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
                  setOlder(rows![0]!.id)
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
            <Items
              items={listed}
              folder={folder}
              status={isAnswering ? 'idle' : atSteps}
              since={since}
              versions={versions}
              plan={askedPlan}
              questions={askedQuestions}
              goesOn={isBusy}
              elsewhere={waitsElsewhere}
              sends={sends}
            />
            {answer !== null && <Written key={answer.id} text={answer.text} writing />}
            <Items
              items={listedAfter}
              folder={folder}
              status={atSteps}
              since={since}
              versions={versions}
              plan={askedPlan}
              questions={askedQuestions}
              goesOn={isBusy}
              elsewhere={waitsElsewhere}
              sends={sends}
            />
            {askedPlan !== null && !isInIt && (
              <PlanItem
                key={planId}
                id={planId}
                text=""
                approved={false}
                over={sends}
                asked={askedPlan}
              />
            )}
            <AskedAside
              asked={aside}
              answers={answers}
              onAnswer={(ask, given) => answerChat(sessionId, ask, given)}
            />
            {/* What the agent starts on at once has its place already; the rest waits below what it does. */}
            <Sending messages={view.sending.filter(({ waits }) => !waits)} />
            <Activity
              // One for each turn.
              key={loaded ? before.findLast(isEnd)?.id : ''}
              doing={doing}
              wrote={endsInWords(view.content, latest)}
              content={view.content}
              end={ending}
            />
            {queued.map((text, index) => (
              <Message key={index} text={text} state="queued" />
            ))}
            <Sending messages={view.sending.filter(({ waits }) => waits)} />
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
          <ToLatest
            asks={
              doing === 'awaitsAnswer' || doing === 'awaitsApproval' ? chatView.now[doing] : null
            }
            onClick={() => end.current?.toEnd()}
          />
        )}
      </div>
    </Arrivals>
  )
}

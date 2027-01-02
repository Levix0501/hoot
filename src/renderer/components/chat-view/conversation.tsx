import { ArrowDown02Icon } from '@hugeicons/core-free-icons'
import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewItem,
  ChatViewStatus,
  ChatViewTool,
  PlanMode,
} from '../../../shared/chat-view'
import { callWords } from '../../lib/call-words'
import type { FindReveal } from '../../lib/chat-find'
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
import { TURN_CHANGES_TAIL, turnChangesMap, type TurnChanges } from '../../lib/turn-changes'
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
import { FindBar, useChatFind, type ChatFindHandle } from './find-bar'
import { watchQuoted } from '../../lib/quote-reveal'
import { Message, UndoRewind } from './message'
import { MessageRail } from './message-rail'
import { Notice, Notices } from './notice'
import { Plan } from './plan'
import type { PlanAsk } from './plan-reply'
import { Prose } from './prose'
import { Questions, type QuestionsAsk } from './questions'
import { Steps } from './steps'
import { SubagentCards } from './subagent'
import { TurnChangesCard } from './turn-changes'

/** How many messages of the user's a conversation has before a rail beside it is of use. */
const RAIL_FROM = 4

/** Messages on their way into the conversation. */
function Sending({ messages }: { messages: readonly SendingMessage[] }) {
  return messages.map(({ id, text }) => (
    <Message key={id} text={text} isSending findItem={`sending:${id}`} />
  ))
}

/** A line across the conversation, with what it says in its middle. */
const DIVIDER =
  'flex w-full items-center gap-3 py-1 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border'

/** Where the agent wrote down in short what came before, to go on from; a click shows what it wrote, where it tells. */
function Compacted({
  summary,
  findItem,
  findReveal,
}: {
  summary: string
  findItem?: string
  findReveal?: FindReveal | null
}) {
  const { chatView } = useMessages()
  const arrives = useArrival('compacted')
  const [open, setOpen] = useState(false)
  const revealNonce = findReveal?.nonce
  const [revealed, setRevealed] = useState<number | undefined>(undefined)
  if (revealNonce !== undefined && revealNonce !== revealed) {
    setRevealed(revealNonce)
    setOpen(true)
  }
  if (summary === '') {
    return (
      <p ref={arrives} className={DIVIDER} data-find-item={findItem}>
        {chatView.compacted}
      </p>
    )
  }
  return (
    <Collapsible ref={arrives} open={open} onOpenChange={setOpen} data-find-item={findItem}>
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
  findItem,
}: {
  item: Extract<ShownItem, { kind: 'background' }>
  folder: string
  findItem?: string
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
      data-find-item={findItem}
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
function Written({
  text: latest,
  writing,
  findItem,
}: {
  text: string
  writing?: boolean
  findItem?: string
}) {
  const text = useDeferredValue(latest)
  return (
    <div ref={useUnrolling('prose', text)} data-chat-apart="" data-find-item={findItem}>
      <Prose text={text} writing={writing} />
    </div>
  )
}

/** What a command of the user's printed. */
function Output({ text, findItem }: { text: string; findItem?: string }) {
  return (
    <pre
      ref={useArrival('output')}
      className={cn('chat-code fade-y-2.5', CARD_HEIGHT)}
      data-user-text=""
      data-find-item={findItem}
    >
      {text}
    </pre>
  )
}

/** What the agent's tool says to the user. */
function Note({ text, findItem }: { text: string; findItem?: string }) {
  return (
    <p
      ref={useArrival('note')}
      className="text-[0.8125rem] text-muted-foreground"
      data-user-text=""
      data-find-item={findItem}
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
  findItem,
  findReveal = null,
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
  /** The id of this item in the conversation, for find. */
  findItem?: string
  /** A match find stepped to in this plan, which opens it to show its full text. */
  findReveal?: FindReveal | null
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
      findItem={findItem}
      revealNonce={findReveal?.nonce}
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
      data-find-item={isAsked ? `ask:${ask.id}` : undefined}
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
  sessionId,
  tool,
  folder,
  status,
  since,
  reveal,
  onOpenSubagent,
}: {
  item: Exclude<ShownItem, { kind: 'plan' | 'questions' }>
  sessionId: string
  tool: ChatViewTool
  folder: string
  /** What the agent does while this is the last thing it did; `idle` once it is not. */
  status: ChatViewStatus
  since: number | null
  /** A match find stepped to in this item, if it is this one. */
  reveal: FindReveal | null
  onOpenSubagent: (callId: string) => void
}) {
  switch (item.kind) {
    case 'message':
      return (
        <Message
          id={item.id}
          text={item.text}
          at={item.at}
          rewinds={item.rewinds}
          findItem={item.id}
        />
      )
    case 'prose':
      return <Written text={item.text} findItem={item.id} />
    case 'steps':
      return (
        <Steps
          steps={item.steps}
          folder={folder}
          status={status}
          since={since}
          findItem={item.id}
          findReveal={reveal}
        />
      )
    case 'subagents':
      return (
        <SubagentCards
          sessionId={sessionId}
          tool={tool}
          calls={item.calls}
          folder={folder}
          onOpen={onOpenSubagent}
        />
      )
    case 'output':
      return <Output text={item.text} findItem={item.id} />
    case 'note':
      return <Note text={item.text} findItem={item.id} />
    case 'background':
      return <Background item={item} folder={folder} findItem={item.id} />
    case 'notice':
      return <Notice level={item.level} text={item.text} detail={item.detail} findItem={item.id} />
    case 'ended':
    case 'stopped':
      return <Ended end={item} findItem={item.id} />
    case 'compacted':
      return <Compacted summary={item.summary} findItem={item.id} findReveal={reveal} />
  }
})

/** The conversation up to the answer that is being written, which is drawn again far more often than this. */
const Items = memo(function Items({
  items,
  sessionId,
  tool,
  folder,
  status,
  since,
  versions,
  plan,
  questions,
  goesOn,
  elsewhere,
  sends,
  findReveal,
  turnChanges,
  onOpenSubagent,
}: {
  items: readonly ShownItem[]
  sessionId: string
  tool: ChatViewTool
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
  /** A match find stepped to in one of these items, passed only to that one. */
  findReveal: FindReveal | null
  /** Per-turn changed-file summaries keyed by the item id they precede. */
  turnChanges?: ReadonlyMap<string, TurnChanges>
  onOpenSubagent: (callId: string) => void
}) {
  const said = sends ? items.length : items.findLastIndex(({ kind }) => kind === 'message')
  const renderItem = (item: ShownItem, index: number) => {
    const isOver = index < said
    const reveal = findReveal !== null && findReveal.itemId === item.id ? findReveal : null
    switch (item.kind) {
      case 'plan':
        return (
          <PlanItem
            key={item.id}
            {...item}
            version={versions.get(item.id)}
            over={isOver}
            asked={plan}
            findItem={item.id}
            findReveal={reveal}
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
            findItem={item.id}
          />
        )
      default:
        return (
          <Item
            key={item.id}
            item={item}
            sessionId={sessionId}
            tool={tool}
            folder={folder}
            status={index === items.length - 1 ? status : 'idle'}
            since={since}
            reveal={reveal}
            onOpenSubagent={onOpenSubagent}
          />
        )
    }
  }
  const out: ReactNode[] = []
  items.forEach((item, index) => {
    const summary = turnChanges?.get(item.id)
    if (summary !== undefined) out.push(<TurnChangesCard key={summary.id} turn={summary} />)
    out.push(renderItem(item, index))
  })
  const tail = turnChanges?.get(TURN_CHANGES_TAIL)
  if (tail !== undefined) out.push(<TurnChangesCard key={tail.id} turn={tail} />)
  return out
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
  items,
  rewound,
  folder,
  asked,
  waitsElsewhere,
  answers,
  focused,
  overlayOpen,
  findRef,
  hidden = false,
  onOpenSubagent,
}: {
  sessionId: string
  tool: ChatViewTool
  view: ChatView
  /** What the tool's rows show as, read once by the chat view. */
  items: readonly ChatViewItem[]
  /** Whether the user took it back to where it ends. */
  rewound: boolean
  folder: string
  /** What the agent asks, if anything. */
  asked: Asked | null
  /** Whether it waits for the user in its terminal alone. */
  waitsElsewhere: boolean
  /** Has the answer to that given from the keyboard. */
  answers: RefObject<AskAnswer | null>
  /** Whether this chat's pane has the keyboard. */
  focused: boolean
  /** Whether a viewer is open over the chat, which takes the keys. */
  overlayOpen: boolean
  /** Where the chat finds what find is about, for its keys. */
  findRef?: RefObject<ChatFindHandle | null>
  /** Hidden while viewing a subagent in place so scroll position and folds stay intact. */
  hidden?: boolean
  onOpenSubagent: (callId: string) => void
}) {
  const { chatView } = useMessages()
  const { rows, earlier, thought, answer, calls, began } = view.content
  const { status, turn, compacting, since } = view.content
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const end = useRef<EndKeeper>(null)
  const [away, setAway] = useState(false)
  /** The first row there was as the user asked for those before it, which are in their places as they come. */
  const [older, setOlder] = useState<string | null>(null)
  /** Loads earlier rows, from the top of the conversation or the find bar. */
  const loadEarlier = useCallback(() => {
    // At the very top, the browser keeps nothing in place.
    if (scroller.current !== null && scroller.current.scrollTop < 1) scroller.current.scrollTop = 1
    const first = rows?.[0]?.id
    if (first !== undefined) setOlder(first)
    showEarlier(sessionId)
  }, [sessionId, rows])
  const isBusy = status !== 'idle'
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
  const turnChanges = useMemo(
    () =>
      turnChangesMap(listed, folder, !isBusy && !isAnswering && !sends && listedAfter.length === 0),
    [listed, folder, isBusy, isAnswering, sends, listedAfter.length],
  )
  const show = useCallback((top: number, smooth: boolean) => end.current?.show(top, smooth), [])
  /** What items the conversation has, for the text that folds away. */
  const findModels = useMemo(() => {
    const models = new Map<string, ShownItem>()
    for (const item of [...listed, ...listedAfter]) {
      if (
        item.kind === 'plan' &&
        askedPlan !== null &&
        askedPlan.id === item.id &&
        askedPlan.card.edited !== undefined
      ) {
        models.set(item.id, { ...item, text: askedPlan.card.edited })
      } else {
        models.set(item.id, item)
      }
    }
    if (askedPlan !== null && !isInIt) {
      models.set(askedPlan.id, {
        kind: 'plan',
        id: askedPlan.id,
        text: askedPlan.card.edited ?? askedPlan.card.plan ?? '',
        approved: false,
      })
    }
    return models
  }, [listed, listedAfter, askedPlan, isInIt])
  const find = useChatFind({
    sessionId,
    scroller,
    end,
    focused,
    overlayOpen,
    models: findModels,
    folder,
    revision: view,
    loadEarlier,
  })
  useLayoutEffect(() => {
    if (findRef === undefined) return
    findRef.current = find
    return () => {
      if (findRef.current === find) findRef.current = null
    }
  })
  /** Where it was as the user took it back (see `EndKeeper.place`). */
  const place = useRef<number>(null)

  const loaded = rows !== null
  useLayoutEffect(() => {
    if (!loaded) return
    const keeper = new EndKeeper(sessionId, scroller.current!, content.current!, setAway)
    end.current = keeper
    watchQuoted(sessionId, { scroller: scroller.current!, show })
    return () => {
      end.current = null
      watchQuoted(sessionId, null)
      keeper.close()
    }
  }, [sessionId, loaded, show])

  // What the user sends shows, wherever they are in it, unless it waits elsewhere (see `WaitingMessages`).
  const next = view.sending.filter(({ waits }) => !waits)
  const sent = next.at(-1)?.id
  useLayoutEffect(() => {
    if (sent !== undefined) end.current?.toEnd()
  }, [sent])

  // Once all of it is back, it is where they left it.
  const wasRewound = useRef(rewound)
  useLayoutEffect(() => {
    if (wasRewound.current && !rewound && !sends) end.current?.backTo(place.current)
    wasRewound.current = rewound
  }, [rewound, sends])

  return (
    // What comes back is in its place at once.
    <Arrivals ready={loaded && rows[0]?.id !== older && !rewound}>
      <div
        className={cn(
          '@container/conversation relative min-h-0 flex-1 fade-y-4 before:hidden after:absolute after:inset-x-5',
          hidden && 'hidden',
        )}
      >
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
            if (!rewound) place.current = end.current?.place ?? null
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
                onClick={loadEarlier}
                data-testid="chat-earlier"
              >
                {chatView.showEarlier}
              </Button>
            )}
            {loaded && !earlier && began.length > 0 && (
              <div
                className="flex flex-col gap-1.5"
                data-testid="chat-began"
                data-find-item="began"
              >
                <Notices notices={began} />
              </div>
            )}
            <Items
              items={listed}
              sessionId={sessionId}
              tool={tool}
              folder={folder}
              status={isAnswering ? 'idle' : atSteps}
              since={since}
              versions={versions}
              plan={askedPlan}
              questions={askedQuestions}
              goesOn={isBusy}
              elsewhere={waitsElsewhere}
              sends={sends}
              findReveal={find.findReveal}
              turnChanges={turnChanges}
              onOpenSubagent={onOpenSubagent}
            />
            {answer !== null && (
              <Written key={answer.id} text={answer.text} writing findItem={String(answer.id)} />
            )}
            <Items
              items={listedAfter}
              sessionId={sessionId}
              tool={tool}
              folder={folder}
              status={atSteps}
              since={since}
              versions={versions}
              plan={askedPlan}
              questions={askedQuestions}
              goesOn={isBusy}
              elsewhere={waitsElsewhere}
              sends={sends}
              findReveal={find.findReveal}
              onOpenSubagent={onOpenSubagent}
            />
            {askedPlan !== null && !isInIt && (
              <PlanItem
                key={planId}
                id={planId}
                text=""
                approved={false}
                over={sends}
                asked={askedPlan}
                findItem={planId}
                findReveal={find.findReveal?.itemId === planId ? find.findReveal : null}
              />
            )}
            <AskedAside
              asked={aside}
              answers={answers}
              onAnswer={(ask, given) => answerChat(sessionId, ask, given)}
            />
            <Arrivals>
              <Sending messages={next} />
            </Arrivals>
            {/* Without anything to say, it would be between what is left and where the message was. */}
            {(ending !== null || !rewound) && (
              <Activity
                // One for each turn.
                key={loaded ? before.findLast(isEnd)?.id : ''}
                doing={doing}
                wrote={endsInWords(view.content, latest)}
                content={view.content}
                end={ending}
              />
            )}
            <Arrivals ready={loaded}>{rewound && <UndoRewind />}</Arrivals>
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
        <FindBar find={find} hasEarlier={hasEarlier(view)} />
      </div>
    </Arrivals>
  )
}

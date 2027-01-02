import './activity.css'
import { useState, type ComponentProps, type ReactNode } from 'react'
import type { ChatViewContent, ChatViewItem } from '../../../shared/chat-view'
import { useCountedUp } from '../../lib/counted-up'
import { durationText, useElapsed, type Elapsed } from '../../lib/elapsed'
import { formatFewTokens } from '../../lib/info-bar'
import { useLasting } from '../../lib/lasting'
import { useMessages } from '../../lib/messages'
import type { Doing } from '../../lib/steps'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Arriving, useArrival } from './arrivals'

/** How long the light takes from one time it goes over a text to the next, in milliseconds. */
const SWEEP_MS = 1_800

/** How long an answer does not go on until the agent is at something else, in milliseconds. */
const PAUSED_MS = 6_000
/** How long an agent takes at most to end its turn after the last it does in one, in milliseconds, or else goes on. */
const ENDS_MS = 500
/** How long nothing comes of the model until that is said, in milliseconds. */
const SILENT_MS = 30_000
/** How long an agent works outside of a turn until it says that it waits for its tasks, in milliseconds: it does for a moment as one starts. */
const OUTSIDE_MS = 1_000

/** The light that goes over a text, as far on its way as all of them are, whenever it starts. */
function Sweep() {
  const [delay] = useState(() => -(performance.now() % SWEEP_MS))
  return (
    <span
      className="sweep"
      style={{ animationDuration: `${SWEEP_MS}ms`, animationDelay: `${delay}ms` }}
      aria-hidden
    />
  )
}

/** A text which a light goes over again and again while it is `lit`, as what is being done is. It has to be cut off at its sides, as a truncated one is, for the light to go over it alone. */
export function Lit({
  lit,
  className,
  children,
  ...props
}: ComponentProps<'span'> & { lit: boolean }) {
  return (
    <span className={cn('relative', className, lit && 'text-foreground')} {...props}>
      {children}
      {lit && <Sweep />}
    </span>
  )
}

/** How a turn ended. */
export type TurnEnd = Extract<ChatViewItem, { kind: 'ended' | 'stopped' }>

/** The line at the end of a turn. */
const TURN = 'flex h-5 items-center gap-2 text-[0.78125rem] text-muted-foreground tabular-nums'

const DOT = <span aria-hidden>·</span>

/** How a turn ended, and how long the agent worked in it, where that is known. */
export function Ended({ end: { kind, took }, findItem }: { end: TurnEnd; findItem?: string }) {
  const { chatView } = useMessages()
  const time = took === undefined ? null : durationText(took)
  return (
    <div
      ref={useArrival('ended')}
      className={TURN}
      data-testid="chat-ended"
      data-find-item={findItem}
    >
      {kind === 'ended' ? (
        time !== null && chatView.took(time)
      ) : (
        <>
          {chatView.stopped}
          {time !== null && (
            <>
              {DOT}
              {time}
            </>
          )}
        </>
      )}
    </div>
  )
}

/** For how long nothing has come of the model, which `wrote` before, or did not, once that is long. */
function Silence({ wrote }: { wrote: boolean }) {
  const { now } = useMessages().chatView
  const [since] = useState(() => Date.now())
  const time = durationText(useElapsed({ ms: SILENT_MS, since }))
  return wrote ? now.silentFor(time) : now.waitedFor(time)
}

/** What is said beside what the agent is at. */
function More({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Arriving name={name} className="flex min-w-0 gap-2" aria-hidden>
      {DOT}
      <span className="min-w-0 truncate">{children}</span>
    </Arriving>
  )
}

/** How many tokens the model wrote so far in its thought, once there are any: by itself, so that nothing else is drawn anew as they go up. */
function Tokens({ count }: { count: number }) {
  const { now } = useMessages().chatView
  // They are told a few at a time, and from a thousand in a turn on in hundreds.
  const shown = useCountedUp(count)
  return shown > 0 && <More name="now:thinking:more">{now.tokens(formatFewTokens(shown))}</More>
}

/** What to say that an agent is at, but for what it is at for a moment alone. */
function useShown(doing: Doing, answer: string | null): Doing {
  const paused = useLasting(doing === 'writing' && answer, PAUSED_MS)
  const goesOn = useLasting(doing === 'working', ENDS_MS)
  const outside = useLasting(doing === 'awaitsTasks', OUTSIDE_MS)
  const isBrief = (doing === 'working' && !goesOn) || (doing === 'awaitsTasks' && !outside)
  /** What a turn can end with, where it is at that. */
  const ending = doing === 'compacting' || (doing === 'writing' && !paused) ? doing : null
  /** The same of the last that it was at for longer. */
  const [last, setLast] = useState(ending)
  if (!isBrief && last !== ending) setLast(ending)
  return ending ?? (isBrief ? last : null) ?? (paused || isBrief ? 'working' : doing)
}

/** What the agent is at, after how long its turn takes, but for its answer, which says that by itself. */
function Now({
  doing,
  wrote,
  time,
  content: { rows, thought, answer, written, beforeThought },
}: {
  doing: Doing
  wrote: boolean
  time: Elapsed | null
  content: ChatViewContent
}) {
  const { now } = useMessages().chatView
  const isAt = useShown(doing, answer?.text ?? null)
  const [is, count] = typeof isAt === 'string' ? [isAt, 0] : [isAt.is, isAt.count]
  /** Changes with whatever comes of the model, or of what it does. */
  const lengths = [rows?.length, thought?.text.length, answer?.text.length, written]
  const heard = [typeof doing === 'string' ? doing : doing.is, ...lengths].join()
  const isQuiet = useLasting(heard, SILENT_MS) && (is === 'working' || is === 'thinking')
  const elapsed = useElapsed(time ?? { ms: 0, since: null })
  /** How many tokens its last thought has so far, at least; 0 where that is not known. */
  const tokens = beforeThought === null ? 0 : Math.max(0, written - beforeThought.written)
  const says = isQuiet ? (wrote ? 'prepares' : 'awaitsModel') : is === 'calling' ? 'working' : is
  const text = now[says]
  /** Whether it is the user's turn, for which it waits. */
  const isTheirs = is === 'awaitsAnswer' || is === 'awaitsApproval'
  const arrives = useArrival(`now:${says}`)
  return (
    <>
      {time !== null && is !== 'writing' && (
        <Arriving name="now:time" className="flex gap-2" aria-hidden>
          <span>{durationText(elapsed)}</span>
          {DOT}
        </Arriving>
      )}
      <Lit
        ref={arrives}
        lit={!isTheirs}
        className={cn('overflow-clip', isTheirs && TEXT_COLORS.amber)}
      >
        {typeof text === 'string' ? text : text(count)}
      </Lit>
      {isQuiet ? (
        <More name={`now:${says}:more`}>
          <Silence wrote={wrote} />
        </More>
      ) : (
        is === 'thinking' && <Tokens count={tokens} />
      )}
    </>
  )
}

/**
 * The end of a conversation, which says what its agent is at, and for how
 * long it has worked; and once the turn is over, how that ended, in the same
 * place. It keeps its place while there is nothing to say, so that nothing
 * moves as a turn starts or ends.
 */
export function Activity({
  doing,
  wrote,
  content,
  end,
}: {
  /** `null` once the agent is done. */
  doing: Doing | null
  /** Whether what came of it last is something it wrote, or thought. */
  wrote: boolean
  content: ChatViewContent
  /** How the turn that is over ended; `null` where that shows further up, or is not known. */
  end: TurnEnd | null
}) {
  const { status, since, worked } = content
  const goesOn = status === 'busy'
  const line = (children: ReactNode, className?: string) => (
    <div
      // Always the last thing in the conversation, so not what the browser keeps in place as that grows.
      className={cn('h-5 [overflow-anchor:none]', className)}
      role="status"
      data-testid="chat-activity"
      data-status={status}
      data-end={end?.kind}
    >
      {children}
    </div>
  )
  if (doing !== null) {
    const known = worked !== null && (!goesOn || since !== null)
    return line(
      <Now
        doing={doing}
        wrote={wrote}
        time={known ? { ms: worked, since: goesOn ? since : null } : null}
        content={content}
      />,
      TURN,
    )
  }
  return line(end !== null && <Ended end={end} />)
}

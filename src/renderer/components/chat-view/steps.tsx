import { ArrowDown01Icon, ArrowRight01Icon, ArrowUp01Icon } from '@hugeicons/core-free-icons'
import { Fragment, useState, type ComponentProps, type ReactNode } from 'react'
import type { ChatViewStatus, ToolCall } from '../../../shared/chat-view'
import type { Messages } from '../../../shared/i18n/messages'
import { callWords } from '../../lib/call-words'
import { durationText, stepTimeText, timeOf, useElapsed } from '../../lib/elapsed'
import { rich, useMessages } from '../../lib/messages'
import {
  callsIn,
  currentCall,
  deedsOf,
  isThought,
  namedFiles,
  purposeOf,
  purposesOf,
  thoughtTitle,
  type Piece,
  type Step,
} from '../../lib/steps'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { LineCounts } from '../tasks/work-changes'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Spinner } from '../ui/spinner'
import { Lit } from './activity'
import { Arrivals, Arriving, useArrival } from './arrivals'
import { CARD_FRAME, UNFOLDS } from './card'
import { Thumbs } from './pictures'
import { iconSteps, StepIcon } from './step-icon'
import { ThoughtText, ToolParts } from './tool-parts'
import { Translate, useShownThought } from './translation'

/** What stands between two things a line says. */
const BETWEEN = ' · '

/** What the icon of a step is in, as wide for each, so that they stand in a line. */
const ICON_BOX = 'flex size-4.5 shrink-0 items-center justify-center'

/** Whether there is more to see of a step than its line says. */
function hasMore(step: Step): boolean {
  if (isThought(step)) return true
  const { parts, changes, pictures, writing } = step
  return !writing && (parts.length > 0 || changes !== undefined || pictures !== undefined)
}

/** Whether the line of a step says all of it while the step is open: a command or a thought is on the card. */
function saysAll(step: Step): boolean {
  return !isThought(step) && !step.parts.some(({ kind }) => kind === 'command')
}

/** The class of what a line says, which goes on in the next lines while it `saysAll`, and is cut off at its end else. */
function lineClass(all: boolean): string {
  return cn(
    'min-w-0 overflow-clip leading-5 transition-[height] duration-320 ease-[cubic-bezier(0.22,1,0.36,1)] [interpolate-size:allow-keywords] motion-reduce:transition-none',
    all ? 'h-auto wrap-anywhere whitespace-normal' : 'h-5 text-ellipsis whitespace-nowrap',
  )
}

/** How many lines of a file a step changed; `null` for one that is about none. */
function linesOf(step: Step): ToolCall['lines'] {
  return isThought(step) ? null : step.lines
}

/** What a step does, or did, in words: what it does that to is for `showWhat` to draw. */
function stepWords(
  step: Step,
  folder: string,
  messages: Messages['chatView'],
  showWhat: (what: readonly Piece[]) => ReactNode,
): readonly ReactNode[] {
  const { doing, did, starts, thinks, thought, subagent } = messages
  if (isThought(step)) {
    const label = step.status === 'running' ? thinks : thought
    return [`${label} `, showWhat([{ text: thoughtTitle(step), isCode: false }])]
  }
  const { verb, what, files, more, isCode } = callWords(step, folder)
  const besides = more === '' ? [] : [' ', showWhat([{ text: more, isCode: false }])]
  if (verb === null) return [what, ...besides]
  if (verb === 'agent') return [`${subagent} `, showWhat([{ text: what, isCode }])]
  const about = files === undefined ? [{ text: what, isCode }] : namedFiles(files, messages)
  if (files === undefined && what === '' && verb in starts) {
    return [starts[verb as keyof typeof starts]]
  }
  const say = (step.status === 'running' ? doing : did)[verb]
  return typeof say === 'string' ? [say, ...besides] : say(showWhat(about))
}

/** The same as one text. */
function stepText(step: Step, folder: string, words: Messages['chatView']): string {
  return stepWords(step, folder, words, (what) => what.map(({ text }) => text).join(''))
    .join('')
    .trim()
}

/** The class of what a line says after what that is for: where there is no room for both, each has at least half of it. */
const HALVES = 'grid grid-cols-[repeat(2,minmax(0,max-content))] items-baseline'

/** What a line says, after the `purpose` of that, where there is one. */
function Purposed({ purpose, children }: { purpose: string; children: ReactNode }) {
  /** Whether the line was there before that, which then moves what it says aside bit by bit. */
  const [comesLater] = useState(purpose === '')
  if (purpose === '') return children
  return (
    <>
      <span
        className={cn(
          'w-max max-w-full truncate',
          comesLater &&
            'transition-[width,opacity] duration-200 ease-out [interpolate-size:allow-keywords] motion-reduce:transition-none starting:w-0 starting:opacity-0',
        )}
        data-testid="chat-step-purpose"
      >
        {purpose}
      </span>
      <span className="truncate before:mx-1.5 before:text-muted-foreground before:content-['·']">
        {children}
      </span>
    </>
  )
}

/** How long steps took, all of them, or take so far where that `goesOn`; nothing where it is not known. */
function Time({
  steps,
  goesOn,
  worksSince,
  className,
}: {
  steps: readonly Step[]
  goesOn: boolean
  /** Since when the agent works; `null` while it does not go on in these. */
  worksSince: number | null
  className?: string
}) {
  const elapsed = useElapsed(timeOf(steps, worksSince), true)
  // The first tenth of a second, or a time that is not known.
  if (elapsed < (goesOn ? 100 : 1)) return null
  return (
    <span className={cn('shrink-0 tabular-nums', className)}>{stepTimeText(elapsed, goesOn)}</span>
  )
}

/** How many lines steps changed in files, if any. */
function Changes({ added, removed, className }: ComponentProps<typeof LineCounts>) {
  if (added + removed === 0) return null
  return <LineCounts added={added} removed={removed} className={cn('text-xs', className)} />
}

/** That a step failed, in place of how long it took. */
function Failed() {
  const { chatView } = useMessages()
  return (
    <span
      className={cn(
        'shrink-0 rounded-md bg-destructive/10 px-1.5 text-xs leading-4.5',
        TEXT_COLORS.destructive,
      )}
    >
      {chatView.failed}
    </span>
  )
}

/**
 * What a line has at its end only while it is `open`. It comes and goes with
 * the room it takes, so that the words before it do not jump.
 */
function WhileOpen({
  open,
  className,
  children,
}: {
  open: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'flex w-max shrink-0 overflow-clip transition-[width,margin,opacity] duration-320 ease-[cubic-bezier(0.22,1,0.36,1)] [interpolate-size:allow-keywords] [overflow-clip-margin:4px] empty:hidden motion-reduce:transition-none',
        className,
        // The gap before what comes next goes with it.
        !open && '-mr-1.5 w-0 opacity-0',
      )}
      inert={!open}
    >
      {children}
    </span>
  )
}

/**
 * A step of a run that is open, on a line of its own, which a click makes the
 * head of a card with what there is to see of it. The card lies behind the
 * line, which stays where it is as the card comes and goes.
 */
function StepRow({
  step,
  folder,
  worksSince,
  startsOpen,
}: {
  step: Step
  folder: string
  worksSince: number | null
  startsOpen: boolean
}) {
  const { chatView } = useMessages()
  const [open, setOpen] = useState(startsOpen)
  const runs = step.status === 'running' && worksSince !== null
  const opens = hasMore(step)
  const lines = linesOf(step)
  const thought = isThought(step) ? step : null
  const { text } = useShownThought(thought)
  const shown = thought === null ? step : { ...thought, text }
  const purpose = purposeOf(step)
  const arrives = useArrival(`step:${step.id}`)
  return (
    <Collapsible
      // What was open while there was no other is there already.
      ref={startsOpen ? undefined : arrives}
      open={open}
      disabled={!opens}
      className="relative isolate transition-[margin] duration-200 before:absolute before:inset-0 before:-z-1 before:rounded-lg before:border before:border-border before:bg-card before:opacity-0 before:shadow-xs/5 before:transition-opacity before:duration-200 has-data-panel-open:mb-1.5 has-data-panel-open:before:opacity-100"
      onOpenChange={setOpen}
      data-testid="chat-step"
      data-status={step.status}
    >
      {/* A click anywhere on the line opens it, but for what lies over that. */}
      <div
        className={cn(
          'group/step relative flex min-w-0 gap-2 rounded-lg px-1.5',
          opens && !open && 'hover:bg-accent',
        )}
      >
        <CollapsibleTrigger className="flex min-w-0 gap-2 text-left outline-none after:absolute after:inset-0 after:rounded-lg enabled:cursor-pointer focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
          <span className={cn(ICON_BOX, 'h-7.5 text-muted-foreground')}>
            {runs ? (
              <Spinner className="size-3.5" />
            ) : (
              <StepIcon
                step={step}
                label={thought === null ? (step as ToolCall).name : undefined}
              />
            )}
          </span>
          <Lit
            lit={runs}
            className={cn(
              lineClass(open && saysAll(step)),
              'my-1.25 text-foreground',
              purpose !== '' && HALVES,
            )}
            data-user-text=""
          >
            <Purposed purpose={purpose}>
              {rich(
                stepWords(shown, folder, chatView, (what) => (
                  <span className={cn('ml-1', !runs && 'text-muted-foreground')}>
                    {what.map(({ text: piece, isCode }, index) => (
                      <span key={index} className={cn(isCode && 'font-mono text-xs')}>
                        {piece}
                      </span>
                    ))}
                  </span>
                )),
              )}
            </Purposed>
          </Lit>
        </CollapsibleTrigger>
        {lines !== null && <Changes {...lines} className="h-7.5 items-center" />}
        <span className="ml-auto flex h-7.5 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          {isThought(step) ? (
            <WhileOpen open={open} className="relative z-1">
              <Translate thought={step} />
            </WhileOpen>
          ) : (
            <Thumbs calls={[step]} className="relative z-1 mr-0.5" />
          )}
          {step.status === 'failed' ? (
            <Failed />
          ) : (
            <Time
              steps={[step]}
              goesOn={step.status === 'running'}
              worksSince={worksSince}
              // What is before it stands in a line, whatever most of them took.
              className="min-w-9 text-right"
            />
          )}
          <span className="size-4">
            {opens && (
              <Icon
                icon={ArrowDown01Icon}
                className={cn(
                  'size-full transition-[rotate,opacity] duration-200',
                  open
                    ? 'rotate-180'
                    : 'opacity-0 group-hover/step:opacity-100 group-has-focus-visible/step:opacity-100',
                )}
              />
            )}
          </span>
        </span>
      </div>
      <CollapsibleContent className={UNFOLDS}>
        {/* Inside the border of the card. */}
        <div className="px-px pb-px">
          <StepParts
            step={step}
            className="overflow-hidden rounded-b-[calc(var(--radius-lg)-1px)] border-t"
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** What there is to see of a step. */
function StepParts({ step, className }: { step: Step; className: string }) {
  return (
    <Arrivals>
      {isThought(step) ? (
        <ThoughtText thought={step} className={className} />
      ) : (
        <ToolParts call={step} className={className} />
      )}
    </Arrivals>
  )
}

/** The steps of a run that is open, each on a line of its own. The one that was open while there was no other (`openedAlone`) still is. */
function StepList({
  steps,
  openedAlone,
  ...row
}: {
  steps: readonly Step[]
  openedAlone: string
  folder: string
  worksSince: number | null
}) {
  return (
    <div className="relative py-0.5 pl-[17px] text-[0.8125rem] before:absolute before:inset-y-1 before:left-[7.5px] before:w-px before:bg-foreground/12">
      {steps.map((step) => (
        <StepRow key={step.id} step={step} startsOpen={step.id === openedAlone} {...row} />
      ))}
    </div>
  )
}

/** What the line of a run says that is over: what the agent did in it. */
function Deeds({ steps, folder }: { steps: readonly Step[]; folder: string }) {
  const { chatView } = useMessages()
  const deeds = deedsOf(steps, folder, chatView)
  if (deeds.length === 0) {
    const { ms } = timeOf(steps, null)
    return ms < 1_000 ? chatView.thought : chatView.thoughtFor(durationText(ms))
  }
  return deeds.map(({ text, added, removed }, index) => (
    <Fragment key={index}>
      {index > 0 && BETWEEN}
      {text}
      <Changes added={added} removed={removed} className="ml-1.5 inline-flex" />
    </Fragment>
  ))
}

/** What the line of a run says while the agent goes on in it: the call it is at, or was last, and what it has thought since. */
function nowText(steps: readonly Step[], folder: string, words: Messages['chatView']): string {
  const call: ToolCall | null = currentCall(steps)
  const last = steps.at(-1)!
  if (call === null) return stepText(last, folder, words)
  const text = stepText(call, folder, words)
  const title = call.status !== 'running' && isThought(last) ? thoughtTitle(last) : ''
  return title === '' ? text : `${text}${BETWEEN}${title}`
}

/** The class of a button that opens a run, or shuts it: no wider than what it says. */
const BUTTON =
  'flex max-w-full min-w-0 gap-2 rounded-lg pr-2.5 pl-1.5 text-left text-muted-foreground outline-none transition-colors duration-150 enabled:cursor-pointer enabled:hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * The steps an agent took one after the other, on one line: the call it is at
 * while it goes on in them, then all it did, each time after what that is for.
 * A click opens them, each on a line of its own, or what there is to see of a
 * single one. The last pictures they gave back show small beside the line
 * without that.
 */
export function Steps({
  steps,
  folder,
  status,
  since,
}: {
  steps: readonly Step[]
  folder: string
  /** What the agent does while it goes on in these; `idle` once it does not. */
  status: ChatViewStatus
  /** Since when it does that; `null` where that is not known. */
  since: number | null
}) {
  const { chatView } = useMessages()
  const [open, setOpen] = useState(false)
  const goesOn = status !== 'idle'
  const worksSince = status === 'busy' ? (since ?? 0) : null
  const only = steps.length === 1 ? steps[0]! : null
  const calls = callsIn(steps)
  const done = calls.filter((call) => call.status === 'done').length
  const failed = calls.filter((call) => call.status === 'failed').length
  const opens = only === null || hasMore(only)
  const lines = only === null ? null : linesOf(only)
  const thought = only !== null && isThought(only) ? only : null
  const { text } = useShownThought(thought)
  /** The call the agent is at, or was last, which alone its line is about while it goes on. */
  const current = goesOn ? currentCall(steps) : null
  const purpose = purposesOf(current === null ? steps : [current]).join(chatView.betweenNames)

  /** The step that was opened while there was no other, which stays open once there is. */
  const [openedAlone, setOpenedAlone] = useState('')

  const line = (
    <>
      <Icon
        icon={ArrowRight01Icon}
        className={cn(
          'my-2 size-4 shrink-0 transition-[rotate] duration-320 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          open && 'rotate-90',
          !opens && 'opacity-40',
        )}
      />
      <span className="flex h-8 shrink-0 items-center">
        {iconSteps(steps).map((step) => (
          <Arriving key={step.id} name={`icon:${step.id}`} className={ICON_BOX}>
            <StepIcon step={step} />
          </Arriving>
        ))}
      </span>
      <Arriving
        name={goesOn || only !== null ? 'steps:now' : 'steps:deeds'}
        className="my-1.5 flex min-w-0 items-baseline gap-1.5 whitespace-nowrap"
      >
        <Lit
          lit={worksSince !== null}
          className={cn(
            lineClass(open && only !== null && saysAll(only)),
            'font-medium',
            purpose !== '' && HALVES,
          )}
          data-user-text=""
        >
          <Purposed key={current?.id} purpose={purpose}>
            {goesOn ? (
              nowText(steps, folder, chatView)
            ) : only !== null ? (
              stepText(thought === null ? only : { ...thought, text }, folder, chatView)
            ) : (
              <Deeds steps={steps} folder={folder} />
            )}
          </Purposed>
        </Lit>
        {lines !== null && <Changes {...lines} />}
        {goesOn && done > 0 && only === null && (
          <span className="shrink-0 tabular-nums">
            {BETWEEN.trimStart()}
            {chatView.done(done)}
          </span>
        )}
        {failed > 0 && (
          <span className={cn('shrink-0 tabular-nums', TEXT_COLORS.destructive)}>
            {BETWEEN.trimStart()}
            {only === null ? chatView.failures(failed) : chatView.failed}
          </span>
        )}
        {(only === null || failed === 0) && (
          <Time
            steps={steps}
            goesOn={goesOn}
            worksSince={worksSince}
            className="opacity-70 before:content-['·_']"
          />
        )}
      </Arriving>
    </>
  )
  return (
    <Collapsible
      ref={useArrival('steps')}
      open={open}
      disabled={!opens}
      // The room around what its line says is a part of the gaps to messages.
      className="min-w-0 has-[+[data-chat-message]]:-mb-1.5 [[data-chat-message]+&]:-mt-1.5"
      onOpenChange={(next) => {
        setOpen(next)
        setOpenedAlone(next && only !== null ? only.id : '')
      }}
      data-testid="chat-steps"
      data-status={status}
      data-chat-folds=""
    >
      {/* While it is open, the line stays at the top as what is below it scrolls by. */}
      <div className="relative -mx-1.5 flex items-center gap-1.5 bg-background text-[0.8125rem] after:pointer-events-none after:absolute after:inset-x-1.5 after:-bottom-px after:h-px after:bg-border after:opacity-0 has-data-panel-open:sticky has-data-panel-open:top-0 has-data-panel-open:z-10 has-data-panel-open:[container-type:scroll-state] [@container_scroll-state(stuck:top)]:after:opacity-100">
        <CollapsibleTrigger
          className={cn(BUTTON, !goesOn && 'enabled:hover:text-foreground')}
          data-chat-fold=""
          {...(only !== null && { 'data-testid': 'chat-step', 'data-status': only.status })}
        >
          <Arrivals>{line}</Arrivals>
        </CollapsibleTrigger>
        {thought === null ? (
          // Beside the first line of what is said, however many there are.
          <Thumbs calls={calls} className="my-0.75 mr-1.5 self-start" />
        ) : (
          <WhileOpen open={open} className="mr-1.5 ml-auto">
            <Translate thought={thought} />
          </WhileOpen>
        )}
      </div>
      <CollapsibleContent className={UNFOLDS}>
        <Arrivals>
          {only !== null ? (
            <div className="pt-1 pb-2">
              <StepParts step={only} className={CARD_FRAME} />
            </div>
          ) : (
            <>
              <StepList
                steps={steps}
                openedAlone={openedAlone}
                folder={folder}
                worksSince={worksSince}
              />
              <div className="mt-1 border-t pt-1">
                <button
                  type="button"
                  className={cn(
                    BUTTON,
                    '-ml-1.5 h-7 items-center text-xs font-medium hover:text-foreground',
                  )}
                  onClick={() => setOpen(false)}
                  data-chat-fold=""
                >
                  <Icon icon={ArrowUp01Icon} className="size-4 shrink-0" />
                  {chatView.collapse}
                </button>
              </div>
            </>
          )}
        </Arrivals>
      </CollapsibleContent>
    </Collapsible>
  )
}

import {
  ArrowDown01Icon,
  ArrowRight02Icon,
  CheckmarkCircle02Icon,
  ListTodoIcon,
  PencilEdit02Icon,
} from '@hugeicons/core-free-icons'
import { useDeferredValue, useMemo, useState, type MouseEvent } from 'react'
import type { PlanMode } from '../../../shared/chat-view'
import { markdownHtml } from '../../lib/markdown-html'
import { useMessages } from '../../lib/messages'
import { planChanges, type PlanChanges } from '../../lib/plan-changes'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { chatField } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { LineCounts } from '../tasks/work-changes'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { useArrival } from './arrivals'
import { CARD_FRAME, CardButton, CardScroll, CopyButton, UNFOLDS } from './card'
import { useChatSession } from './chat-session'
import { AskedBy } from './choices'
import { PlanEditor } from './plan-editor'
import { PlanReply, useModeNames, type PlanAsk } from './plan-reply'
import { elementsOf, Prose, ProseBlocks } from './prose'

/** How high a plan is at most, so that its start and the ways to answer it are in sight at once. */
const PLAN_HEIGHT = 'max-h-90'

/** What the agent may do without asking since it goes by its plan, and that it planned before. */
function ModeChange({ to }: { to: PlanMode }) {
  const names = useModeNames()
  return (
    <span
      className="flex min-w-0 items-center gap-1 text-muted-foreground"
      data-testid="chat-plan-went"
    >
      <span className="flex shrink-0 items-center gap-1 @max-md/conversation:hidden">
        {names.plan}
        <Icon icon={ArrowRight02Icon} className="size-3.5" />
      </span>
      <span className="min-w-0 truncate">{names[to]}</span>
    </span>
  )
}

/** What changed in a plan since what it said `before`, but for one that is not `ready`. */
function useChanges(text: string, before: string | undefined, ready: boolean): PlanChanges | null {
  return useMemo(() => {
    if (before === undefined || !ready) return null
    const [old, now] = [before, text].map((plan) => elementsOf(markdownHtml(plan)))
    const changes = planChanges(old!, now!)
    return changes.added + changes.removed > 0 ? changes : null
  }, [text, before, ready])
}

/**
 * What the agent means to do, as a part of the conversation, and what changed
 * in it since the version before, or as the user edited it. While they are
 * asked about it, they can do that where it is, and the ways to answer are
 * under it. Once they approved it, or said something else, it is one line,
 * with the way to see it again.
 */
export function Plan({
  text,
  before,
  approved,
  mode,
  version,
  writing,
  over,
  ask,
  findItem,
  revealNonce,
}: {
  text: string
  /** What it said before, where that was something else. */
  before?: string
  approved: boolean
  /** What the agent went on to do without asking, once it was approved, where that is known. */
  mode?: PlanMode
  /** The number of its version, where it is not the first. */
  version?: number
  /** Whether the agent still writes it. */
  writing: boolean
  /** Whether the user said something after it. */
  over: boolean
  /** What the user is asked about it; `null` while they are not. */
  ask: PlanAsk | null
  /** The id of this item in the conversation, for find. */
  findItem?: string
  /** A new value opens the plan to show the full text of a match find stepped to. */
  revealNonce?: number
}) {
  const { chatView, tabs } = useMessages()
  const { id } = useChatSession()
  /** What the user has just answered, which the agent says a moment later. */
  const [answer, setAnswer] = useState<{ allow: boolean; mode?: PlanMode } | null>(null)
  /** The last there was to ask, which is in sight as it folds away. */
  const [asked, setAsked] = useState(ask)
  if (ask !== null && ask !== asked) setAsked(ask)
  /** What there was of it at first: what comes after that is written before the user's eyes. */
  const [first] = useState(text)
  const isWritten = writing && text !== first
  const isApproved = approved || answer?.allow === true
  const wentTo = mode ?? answer?.mode
  const folds = isApproved || over
  const isAsked = ask !== null && !over && answer === null

  const [opened, setOpened] = useState(false)
  const isOpen = !folds || opened
  /** Whether it was more than a line at any time. */
  const [wasOpen, setWasOpen] = useState(isOpen)
  /** What it shows of itself: what changed in it, until it is over, unless the user picks otherwise. */
  const [shows, setShows] = useState<'text' | 'changes' | 'editor'>(isOpen ? 'changes' : 'text')
  const [revealed, setRevealed] = useState<number | undefined>(undefined)
  if (revealNonce !== undefined && revealNonce !== revealed) {
    setRevealed(revealNonce)
    setOpened(true)
    setWasOpen(true)
    setShows('text')
  }
  const isEdited = isAsked && ask.card.edits === true && shows === 'editor'
  const changes = useChanges(text, before, wasOpen && !writing && !isEdited)
  const shown = useDeferredValue(text)
  const toField = () => chatField(id)?.focus({ preventScroll: true })
  /** Shows something of it, or no longer. */
  const toggle = (what: 'changes' | 'editor', isShown: boolean) => (event?: MouseEvent) => {
    setShows(isShown ? 'text' : what)
    // What the user types next is an answer to it.
    if (event?.detail !== 0 && (isShown || what === 'changes')) toField()
  }
  const plain = <Prose text={shown} writing={isWritten} className="pr-1 pl-4" />
  return (
    <Collapsible
      ref={useArrival('plan')}
      open={isOpen}
      onOpenChange={(open) => {
        setOpened(open)
        if (!open) return
        setWasOpen(true)
        setShows('text')
      }}
      className={CARD_FRAME}
      data-chat-apart=""
      data-testid="chat-plan"
      data-state={isApproved ? 'approved' : over ? 'over' : isAsked ? 'asks' : 'open'}
      data-find-item={findItem}
    >
      <div className="flex h-10 items-center gap-2 pr-2 pl-4 text-[0.8125rem]">
        {isAsked ? (
          <AskedBy />
        ) : (
          <Icon
            icon={isApproved ? CheckmarkCircle02Icon : ListTodoIcon}
            className={cn(
              'size-4 shrink-0',
              isApproved ? TEXT_COLORS.emerald : 'text-muted-foreground',
            )}
          />
        )}
        <span className="shrink-0 font-medium">
          {isApproved ? chatView.planApproved : chatView.plan}
        </span>
        {isApproved
          ? wentTo !== undefined && <ModeChange to={wentTo} />
          : version !== undefined && (
              <span className="min-w-0 truncate text-muted-foreground">
                {chatView.planVersion(version)}
              </span>
            )}
        <span className="ml-auto flex shrink-0 items-center gap-1" data-find-ignore="">
          {isOpen && changes !== null && (
            <Button
              size="xs"
              variant="ghost"
              className="text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
              aria-pressed={shows === 'changes'}
              onClick={toggle('changes', shows === 'changes')}
              data-testid="chat-plan-changes"
            >
              {tabs.changes}
              <LineCounts added={changes.added} removed={changes.removed} />
            </Button>
          )}
          {isAsked && ask.card.edits && (
            <CardButton
              icon={PencilEdit02Icon}
              label={chatView.editPlan}
              pressed={isEdited}
              onClick={toggle('editor', isEdited)}
              testId="chat-plan-edit"
            />
          )}
          {isOpen && <CopyButton text={text} />}
          {folds && (
            <CollapsibleTrigger
              render={
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-muted-foreground aria-expanded:bg-transparent"
                />
              }
              data-testid="chat-plan-toggle"
            >
              {opened ? chatView.hidePlan : chatView.showPlan}
              <Icon
                icon={ArrowDown01Icon}
                className={cn(
                  'size-3.5 transition-[rotate] duration-320 motion-reduce:transition-none',
                  opened && 'rotate-180',
                )}
              />
            </CollapsibleTrigger>
          )}
        </span>
      </div>
      <CollapsibleContent className={UNFOLDS}>
        <CardScroll showsEnd={isWritten} className={PLAN_HEIGHT}>
          {isEdited ? (
            <PlanEditor
              text={text}
              onEdit={ask.onEdit}
              onApprove={() => ask.answers.current?.answer(true)}
              onLeave={toggle('editor', true)}
            >
              {plain}
            </PlanEditor>
          ) : changes !== null && shows === 'changes' ? (
            <ProseBlocks blocks={changes.blocks} className="pr-1 pl-4" />
          ) : (
            plain
          )}
        </CardScroll>
        <Collapsible open={isAsked}>
          <CollapsibleContent className={UNFOLDS}>
            {asked !== null && (
              <PlanReply
                ref={isAsked ? asked.answers : undefined}
                ask={{
                  ...asked,
                  onAnswer: (allow, picked) => {
                    if (!isAsked) return
                    setAnswer({ allow, mode: picked })
                    asked.onAnswer(allow, picked)
                    toField()
                  },
                }}
                onLeaveEditor={isEdited ? toggle('editor', true) : null}
              />
            )}
          </CollapsibleContent>
        </Collapsible>
      </CollapsibleContent>
    </Collapsible>
  )
}

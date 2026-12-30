import { Fragment, useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import type {
  AlwaysAllowed,
  AskCard as AnyAsk,
  AskedQuestion,
  ChatViewAnswer,
  ToolCall,
} from '../../../shared/chat-view'
import { firstLine } from '../../../shared/conversation-parts'
import { callSubject, pathIn } from '../../lib/call-words'
import { rich, useMessages } from '../../lib/messages'
import { isSubmitKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { SubmitKeys } from '../submit-hint'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Input } from '../ui/input'
import { Kbd } from '../ui/kbd'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { useArrival } from './arrivals'
import { CARD_FRAME, Scrolls } from './card'
import { StepIcon } from './step-icon'
import { WholeParts } from './tool-parts'

/** What an agent asks beside the conversation; a plan is a part of that (see `Plan`). */
export type Ask = Exclude<AnyAsk, { kind: 'plan' }>

interface Answers {
  /** What the main button does; `null` while it cannot. */
  confirm: (() => void) | null
  confirmLabel: string
  /** The keys that do that too, as the button then says: ⌘↵ unless told otherwise. */
  keys?: 'submit' | 'enter' | null
  /** `null` where there is nothing to say no to. */
  cancel: (() => void) | null
  cancelLabel: string
  /** Whether Escape does that, as the button then says. */
  escapes?: boolean
  more?: ReactNode
  className?: string
}

/** The ways to answer what the agent asks, each with the keys that do the same; the first starts where the text above it does. */
export function AnswerButtons({
  confirm,
  confirmLabel,
  keys = 'submit',
  cancel,
  cancelLabel,
  escapes = true,
  more,
  className,
}: Answers) {
  return (
    <div
      className={cn('flex shrink-0 items-end gap-2 py-3 pr-3 pl-1.25', className)}
      // Not the second click of a double one, which would answer what took the place of what the first did.
      onClickCapture={(event) => {
        if (event.detail > 1) event.stopPropagation()
      }}
    >
      {cancel !== null && (
        <Button size="sm" variant="ghost" onClick={cancel} data-testid="chat-ask-cancel">
          {cancelLabel}
          {escapes && <Kbd aria-hidden>Esc</Kbd>}
        </Button>
      )}
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
        {more}
        <Button
          size="sm"
          disabled={confirm === null}
          onClick={() => confirm?.()}
          data-testid="chat-ask-confirm"
        >
          {confirmLabel}
          {keys === 'submit' && (
            <SubmitKeys className="h-5 *:bg-primary-foreground/15 *:text-primary-foreground/70" />
          )}
          {keys === 'enter' && (
            <Kbd aria-hidden className="bg-primary-foreground/15 text-primary-foreground/70">
              ↵
            </Kbd>
          )}
        </Button>
      </span>
    </div>
  )
}

/**
 * What the agent asks: what `children` say of it, and under them the ways to
 * answer. ⌘↵ gives the answer of its main button, Escape says no. It takes
 * the keyboard itself, not one of its buttons, so that what the user was
 * typing as it came answers nothing.
 */
function Card({ children, ...answers }: Answers & { children?: ReactNode }) {
  const { confirm, cancel } = answers
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.repeat) return
    if (isSubmitKey(event)) confirm?.()
    else if (event.key === 'Escape') cancel?.()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      ref={useArrival(useId())}
      role="group"
      tabIndex={-1}
      className="flex max-h-[min(36rem,70vh)] flex-col overflow-hidden rounded-xl border bg-background shadow-sm outline-none"
      onKeyDown={onKeyDown}
      data-chat-field=""
      data-testid="chat-ask"
    >
      {children && (
        <div className="-mb-2 flex min-h-0 flex-col gap-3 overflow-y-auto pl-4 scrollbar-pr-4 fade-y-3 before:-mb-2 after:-mt-3">
          <Scrolls value>{children}</Scrolls>
        </div>
      )}
      <AnswerButtons {...answers} />
    </div>
  )
}

/** What a call the user is to allow is for, but for a command, which the card under it has. */
function askedSubject(call: ToolCall, folder: string): string {
  const command = call.parts.find((part) => part.kind === 'command')
  const isOnCard = command !== undefined && firstLine(command.text) === call.subject
  return isOnCard ? '' : callSubject(call, folder)
}

/** What allowing it from now on takes in, as its button says it. */
function AlwaysLabel({ always, folder }: { always: AlwaysAllowed; folder: string }) {
  const { chatView } = useMessages()
  if (always.kind === 'edits') return chatView.allowEdits
  const ofFiles = always.kind === 'files'
  const these = (
    <span key="these" className="font-mono text-xs" data-user-text="">
      {(ofFiles ? always.files.map((file) => pathIn(folder, file)) : always.these).join(', ')}
    </span>
  )
  return rich((ofFiles || always.session ? chatView.allowInSession : chatView.allowAlways)(these))
}

function ApprovalCard({
  ask,
  agent,
  folder,
  onAnswer,
}: {
  ask: Extract<Ask, { kind: 'approval' }>
  agent: string | null
  folder: string
  onAnswer: (answer: ChatViewAnswer) => void
}) {
  const { chatView } = useMessages()
  const { calls, always } = ask
  return (
    <Card
      confirm={() => onAnswer({ allow: true })}
      confirmLabel={chatView.allow}
      cancel={() => onAnswer({ allow: false })}
      cancelLabel={chatView.deny}
      more={
        always !== null && (
          <Button
            size="sm"
            variant="outline"
            // All of what it allows is in sight, over as many lines as that takes.
            className="h-auto min-h-7 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere"
            onClick={() => onAnswer({ allow: true, always: true })}
            data-testid="chat-ask-always"
          >
            <span className="min-w-0">
              <AlwaysLabel always={always} folder={folder} />
            </span>
          </Button>
        )
      }
    >
      {calls.map((call, index) => (
        <Fragment key={call.id}>
          <div className="flex min-w-0 gap-2 text-sm">
            <StepIcon step={call} className="mt-0.5 size-4 text-muted-foreground" />
            <span className="shrink-0 font-medium">{call.name}</span>
            <span className="min-w-0 wrap-anywhere text-muted-foreground" data-user-text="">
              {askedSubject(call, folder)}
            </span>
            {index === 0 && agent !== null && (
              <span className="ml-auto shrink-0 text-xs/5 text-muted-foreground" data-user-text="">
                {agent}
              </span>
            )}
          </div>
          {call.parts.length > 0 && (
            // As high as all of it, so that the card scrolls.
            <WholeParts call={call} className={cn('shrink-0', CARD_FRAME)} />
          )}
        </Fragment>
      ))}
    </Card>
  )
}

/** What the user picked for a question: some of what it offers, and an answer of their own, where they chose to give one. */
interface Picked {
  labels: readonly string[]
  own: boolean
  text: string
}

const NOTHING: Picked = { labels: [], own: false, text: '' }

/** The answer to a question, as the agent takes it; empty for none. */
export function answerTo(question: AskedQuestion, { labels, own, text }: Picked): string {
  const picked = question.options
    .map(({ label }) => label)
    .filter((label) => labels.includes(label))
  return [...picked, ...(own ? [text.trim()] : [])].filter(Boolean).join(', ')
}

/** The value of the row for the user's own answer, which is no answer's label. */
const OWN = '\0own'

const OPTION =
  'flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent'

function Question({
  question,
  picked,
  onPick,
  onSubmit,
}: {
  question: AskedQuestion
  picked: Picked
  onPick: (picked: Picked) => void
  onSubmit: () => void
}) {
  const { chatView } = useMessages()
  const { options, several } = question
  const pick = (value: string, on: boolean) => {
    if (value === OWN) onPick({ ...picked, ...(several ? {} : { labels: [] }), own: on })
    else if (!several) onPick({ ...picked, labels: [value], own: false })
    else {
      const others = picked.labels.filter((label) => label !== value)
      onPick({ ...picked, labels: on ? [...others, value] : others })
    }
  }
  const control = (value: string, checked: boolean) =>
    several ? (
      <Checkbox
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(on) => pick(value, on)}
        aria-label={value === OWN ? chatView.ownAnswer : value}
      />
    ) : (
      <RadioGroupItem
        className="mt-0.5"
        value={value}
        aria-label={value === OWN ? chatView.ownAnswer : value}
      />
    )
  // What the answer picked comes to, or before one is, the first there is something to see of.
  const seen = options.filter(({ preview }) => preview !== null)
  const preview = (seen.find(({ label }) => picked.labels.includes(label)) ?? seen[0])?.preview
  const rows = (
    <>
      {options.map(({ label, description }) => (
        <label key={label} className={OPTION}>
          {control(label, picked.labels.includes(label))}
          <span className="min-w-0" data-user-text="">
            <span className="block">{label}</span>
            <span className="block text-[0.8125rem] text-muted-foreground">{description}</span>
          </span>
        </label>
      ))}
      <label className={OPTION}>
        {control(OWN, picked.own)}
        <Input
          // Its text starts where the labels above it do.
          className="-my-1 -ml-[7px] h-7 border-transparent bg-transparent px-1.5 shadow-none dark:bg-transparent"
          placeholder={chatView.ownAnswer}
          value={picked.text}
          onChange={(event) =>
            onPick({
              labels: several ? picked.labels : [],
              own: event.target.value !== '',
              text: event.target.value,
            })
          }
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || isSubmitKey(event)) return
            event.preventDefault()
            onSubmit()
          }}
        />
      </label>
    </>
  )
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" data-testid="chat-question">
      <legend className="mb-1.5 text-sm font-medium" data-user-text="">
        {question.question}
      </legend>
      {several ? (
        <div className="grid gap-0.5">{rows}</div>
      ) : (
        <RadioGroup
          className="gap-0.5"
          value={picked.own ? OWN : (picked.labels[0] ?? null)}
          onValueChange={(value) => pick(String(value), true)}
        >
          {rows}
        </RadioGroup>
      )}
      {preview !== undefined && preview !== null && (
        <pre className="chat-code max-h-72 fade-y-2.5" data-user-text="">
          {preview}
        </pre>
      )}
    </fieldset>
  )
}

function QuestionsCard({
  questions,
  onAnswer,
}: {
  questions: readonly AskedQuestion[]
  onAnswer: (answer: ChatViewAnswer) => void
}) {
  const { common, chatView } = useMessages()
  const [picked, setPicked] = useState<readonly Picked[]>(() =>
    questions.map(({ current }) =>
      current === undefined ? NOTHING : { ...NOTHING, labels: [current] },
    ),
  )
  const answers = questions.map((question, index) => answerTo(question, picked[index]!))
  const submit = answers.every((answer) => answer !== '')
    ? () =>
        onAnswer({
          allow: true,
          answers: Object.fromEntries(
            questions.map(({ question }, index) => [question, answers[index]!]),
          ),
        })
    : null
  return (
    <Card
      confirm={submit}
      confirmLabel={chatView.submit}
      cancel={() => onAnswer({ allow: false })}
      cancelLabel={common.cancel}
    >
      {questions.map((question, index) => (
        <Question
          key={index}
          question={question}
          picked={picked[index]!}
          onPick={(next) =>
            setPicked((before) => before.map((each, at) => (at === index ? next : each)))
          }
          onSubmit={() => submit?.()}
        />
      ))}
    </Card>
  )
}

/** Something the agent asks, with the ways to answer it: to allow a call of a tool, or what to go by. */
export function AskCard({
  ask,
  agent,
  folder,
  onAnswer,
}: {
  ask: Ask
  /** The subagent that asks, by its type; `null` for the session's own agent. */
  agent: string | null
  folder: string
  onAnswer: (answer: ChatViewAnswer) => void
}) {
  switch (ask.kind) {
    case 'approval':
      return <ApprovalCard ask={ask} agent={agent} folder={folder} onAnswer={onAnswer} />
    case 'questions':
      return <QuestionsCard questions={ask.questions} onAnswer={onAnswer} />
  }
}

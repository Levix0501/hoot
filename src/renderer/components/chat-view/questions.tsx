import {
  ArrowDown01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  MessageCircleQuestionMarkIcon,
  PencilEdit02Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { AskedQuestion } from '../../../shared/chat-view'
import { firstLine, pickedIn } from '../../../shared/conversation-parts'
import {
  answersOf,
  begin,
  nextOf,
  offered,
  picked,
  startOf,
  written,
  type Progress,
} from '../../lib/asked-questions'
import { codeBlock } from '../../lib/code-blocks'
import { useMessages } from '../../lib/messages'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Kbd } from '../ui/kbd'
import { Arriving, useArrival } from './arrivals'
import { CARD_FRAME, CardButton, UNFOLDS } from './card'
import { useChatSession } from './chat-session'
import {
  AskedBy,
  ChoiceList,
  ChoiceMark,
  EMPTY,
  FILLED,
  FIRST_LINE,
  LABEL,
  MARKED,
  NOTE,
  OWN,
  useAskKeys,
  useChoices,
  type AskAnswer,
  type Choice,
} from './choices'
import { Code } from './code'
import { Prose } from './prose'

/** What the user is asked. */
export interface QuestionsAsk {
  id: number
  /** Has the answer given from the keyboard. */
  answers: RefObject<AskAnswer | null>
  /** Gives the answer to each question, empty to those without one; `null` to answer none. */
  onAnswer: (answers: readonly string[] | null) => void
}

/** How far the user got with what the agent of each session asks, for when its chat shows again. */
const kept = new Map<string, Progress>()

/** How long an answer shows as picked before the next question comes, in milliseconds. */
const PICKED_MS = 170

/** What a question is about, in a word or two where the agent says so. */
function titleOf({ header, question }: AskedQuestion): string {
  return header || firstLine(question)
}

/** What the user answered to a question, in words. */
function useAnswerWords(): (question: AskedQuestion, answer: string) => string {
  const { chatView } = useMessages()
  return (question, answer) => {
    const { labels, own } = pickedIn(question, answer)
    const said = [...labels.map((label) => offered(label).text), own].filter(Boolean)
    return said.join(chatView.betweenNames) || chatView.unanswered
  }
}

/** An answer the agent offers, by what it says, and that it would pick it. */
function OptionLabel({ label }: { label: string }) {
  const { chatView } = useMessages()
  const { text, isRecommended } = offered(label)
  return (
    <>
      {text}
      {isRecommended && (
        <span className="ml-2 inline-block rounded-sm bg-muted px-1.5 align-[0.0625rem] font-sans text-[0.6875rem]/4.5 text-muted-foreground">
          {chatView.recommended}
        </span>
      )}
    </>
  )
}

/** The block of code that is all there is of a preview, and what that says it is in. */
const FENCED = /^\s*```(\w*)[^\n]*\n([\s\S]*?)\n?```\s*$/

/** The answers to a question, beside what the one of them that is `shown` would come to, where the agent drew that. There is room for the largest of these all the time. */
function Options({
  options,
  shown,
  children,
}: {
  options: AskedQuestion['options']
  /** Whose preview shows, if it has one. */
  shown: (index: number) => boolean
  children: ReactNode
}) {
  const withPreview = options.flatMap(({ preview }, index) => (preview === null ? [] : [index]))
  const [first] = withPreview
  if (first === undefined) return children
  const at = withPreview.find(shown) ?? first
  return (
    <div className="grid items-start @2xl/conversation:grid-cols-[minmax(0,1fr)_fit-content(55%)]">
      {children}
      <div className="mx-4 mt-1 mb-4 grid min-w-0 @2xl/conversation:ml-2">
        {options.map(({ label, preview }, index) => {
          if (preview === null) return null
          const [, says = '', code = preview] = FENCED.exec(preview) ?? []
          const block = codeBlock(says, code, false)
          return (
            <pre
              key={label}
              // Its lines are as the agent drew them.
              className={cn(
                'chat-code col-start-1 row-start-1 max-h-72 fade-y-2.5 whitespace-pre! [--fade:color-mix(in_srgb,var(--foreground)_4%,var(--card))]!',
                index !== at && 'invisible',
              )}
              data-user-text=""
            >
              <Code text={code} language={'language' in block ? block.language : null} />
            </pre>
          )
        })}
      </div>
    </div>
  )
}

/** Has what is around something grow and shrink along with it, rather than at once. */
function Grows({ children }: { children: ReactNode }) {
  const outside = useRef<HTMLDivElement>(null)
  const inside = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const content = inside.current!
    const sizes = new ResizeObserver(() => {
      outside.current!.style.height = `${content.offsetHeight}px`
    })
    sizes.observe(content)
    return () => sizes.disconnect()
  }, [])
  return (
    <div
      ref={outside}
      className="overflow-clip transition-[height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
    >
      <div ref={inside} className="flow-root">
        {children}
      </div>
    </div>
  )
}

/** The questions as tabs, each with a tick once it is answered, and after them the one that gives the answers. */
function Tabs({
  questions,
  answers,
  at,
  onOpen,
}: {
  questions: readonly AskedQuestion[]
  answers: readonly string[]
  at: number
  onOpen: (index: number) => void
}) {
  const { submit } = useMessages().chatView
  return (
    <div className={cn(MARKED, 'h-10 border-b pr-11 pl-4')}>
      <span className="flex items-center justify-center">
        <AskedBy />
      </span>
      <div role="tablist" className="flex min-w-0 gap-2.5">
        {[...questions.map(titleOf), submit].map((title, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            aria-selected={index === at}
            tabIndex={-1}
            className={cn(
              'flex min-w-0 cursor-pointer items-center gap-1 outline-none',
              index === at ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
            // The keys stay where they are.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onOpen(index)}
            data-testid="chat-question-tab"
          >
            <span
              className={cn(
                'relative flex h-full min-w-0 items-center',
                index === at &&
                  'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary',
              )}
            >
              <span className="truncate" data-user-text={index < questions.length ? '' : undefined}>
                {title}
              </span>
            </span>
            {/* There is room for the tick all the time, so that none of them moves. */}
            {index < questions.length && (
              <span className="flex size-3.5 shrink-0">
                {answers[index] !== '' && (
                  <Arriving name={`question:${index}:answered`} className="flex">
                    <Icon icon={Tick02Icon} className={cn('size-3.5', TEXT_COLORS.emerald)} />
                  </Arriving>
                )}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

/** All the user answered, before they give it. */
function Review({
  questions,
  answers,
}: {
  questions: readonly AskedQuestion[]
  answers: readonly string[]
}) {
  const wordsOf = useAnswerWords()
  return (
    <dl className="grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1.5 pt-3.5 pr-4 pb-2.5 pl-11.5 text-[0.8125rem]/5">
      {questions.map((question, index) => (
        <Fragment key={index}>
          <dt className="truncate text-muted-foreground" data-user-text="">
            {titleOf(question)}
          </dt>
          <dd
            className={cn('wrap-anywhere', answers[index] === '' && 'text-muted-foreground')}
            data-user-text=""
          >
            {wordsOf(question, answers[index]!)}
          </dd>
        </Fragment>
      ))}
    </dl>
  )
}

/**
 * The questions as the user answers them, one at a time. An answer goes on to
 * the next, and that to a single question is given at once; after several
 * come all their answers, for the user to look at and give. The left and
 * right arrow keys go from one to another, ⌘↵ does what goes on, and Escape
 * answers nothing (see `useChoices` for the others).
 */
function Asking({
  questions,
  ask,
  isAsked,
  onAnswer,
}: {
  questions: readonly AskedQuestion[]
  ask: QuestionsAsk
  /** Whether the user can still answer; what they did shows as it folds away. */
  isAsked: boolean
  onAnswer: QuestionsAsk['onAnswer']
}) {
  const { chatView, common } = useMessages()
  const { id } = useChatSession()
  const [progress, setProgress] = useState(() => {
    const before = kept.get(id)
    return before?.ask === ask.id ? before : begin(ask.id, questions)
  })
  const { at, given } = progress
  /** The one that is open; none where all answers are given. */
  const question = questions[at]
  const isSingle = questions.length === 1
  const answers = answersOf(questions, progress)
  const isAnswered = answers.some((answer) => answer !== '')
  const { card, ...keys } = useAskKeys(isAsked)
  /** Whether the next question comes once the user saw what they picked. */
  const [isGoingOn, setIsGoingOn] = useState(false)

  const change = (next: Progress) => {
    kept.set(id, next)
    setProgress(next)
  }
  const finish = (all: readonly string[] | null) => {
    if (!isAsked) return
    kept.delete(id)
    onAnswer(all)
  }
  const startIn = (next: Progress): string => {
    const opened = questions[next.at]
    return opened === undefined ? '' : String(startOf(opened, next.given[next.at]!) ?? OWN)
  }
  const open = (index: number) => {
    const next = { ...progress, at: index }
    choices.goTo(startIn(next), () => change(next))
  }
  /** Goes on to what is next, or gives the answers, if there are any. */
  const goOn = () => {
    if (question !== undefined && !isSingle) open(nextOf(questions, progress))
    else if (isAnswered) finish(answers)
  }

  const list = (question?.options ?? []).map(({ label, description }, index): Choice => ({
    id: String(index),
    kind: question!.several ? 'tick' : 'pick',
    label: <OptionLabel label={label} />,
    note: description,
    isPicked: given[at]!.labels.includes(label),
    testId: 'chat-question-option',
  }))
  if (question !== undefined && question.current === undefined && question.takesWords !== false) {
    list.push({
      id: OWN,
      kind: 'write',
      label: chatView.ownAnswer,
      text: given[at]!.own,
      onWrite: (text) => {
        if (isAsked) change(written(questions, progress, text))
      },
      testId: 'chat-question-own',
    })
  }
  if (question === undefined || question.several) {
    const isLast = question === undefined || isSingle
    list.push({
      id: 'next',
      kind: 'next',
      label: isLast ? chatView.submit : chatView.nextQuestion,
      isReady: !isLast || isAnswered,
      testId: 'chat-ask-confirm',
    })
  }
  if (question === undefined) list.push({ id: 'cancel', kind: 'no', label: common.cancel })
  const choices = useChoices({
    ref: isAsked ? ask.answers : undefined,
    isAsked,
    keys,
    list,
    start: startIn(progress),
    onChoose: (choice) => {
      if (isGoingOn) return
      if (choice.kind === 'no') finish(null)
      else if (choice.kind !== 'pick' && choice.kind !== 'tick') goOn()
      else {
        const next = picked(questions, progress, question!.options[Number(choice.id)]!.label)
        choices.goTo(choice.id, () => change(next))
        if (choice.kind === 'tick') return
        if (isSingle) finish(answersOf(questions, next))
        else setIsGoingOn(true)
      }
    },
    onConfirm: () => {
      if (isGoingOn) return
      // What is lit is an answer to it, as long as it has none.
      if (question !== undefined && !question.several && answers[at] === '') {
        choices.choose(choices.at)
      } else goOn()
    },
    onCancel: () => {
      // What is written is not to be lost.
      if (question === undefined || given[at]!.own.trim() === '') finish(null)
    },
    onTurn: isSingle
      ? undefined
      : (way) => {
          const to = at + way
          if (!isGoingOn && to >= 0 && to <= questions.length) open(to)
        },
  })
  const goOnNow = useEffectEvent(() => {
    setIsGoingOn(false)
    if (isAsked) goOn()
  })
  useEffect(() => {
    if (!isGoingOn) return undefined
    const timer = setTimeout(goOnNow, PICKED_MS)
    return () => clearTimeout(timer)
  }, [isGoingOn])

  const rows = (
    <ChoiceList
      key={at}
      choices={choices}
      question={question?.question}
      className="px-1.5 pb-1.5"
    />
  )
  return (
    <div
      role="group"
      {...card}
      aria-activedescendant={choices.lit}
      className="relative outline-none"
      data-chat-asks={isAsked ? 'questions' : undefined}
    >
      {!isSingle && (
        <Tabs
          questions={questions}
          answers={answers}
          at={at}
          onOpen={(index) => {
            if (!isGoingOn) open(index)
          }}
        />
      )}
      <CardButton
        icon={Cancel01Icon}
        label={common.cancel}
        keys={<Kbd>Esc</Kbd>}
        // In the middle of the line it is on.
        className={cn('absolute right-2 z-2', isSingle ? 'top-3' : 'top-2')}
        onClick={() => finish(null)}
        testId="chat-ask-cancel"
      />
      <Grows>
        {question === undefined ? (
          <>
            <Review questions={questions} answers={answers} />
            {rows}
          </>
        ) : (
          <>
            <div className={cn(MARKED, 'pt-2.75 pb-1.5 pl-4', isSingle ? 'pr-11' : 'pr-4')}>
              <span className="flex h-[calc(1.5*var(--content-rem))] items-center justify-center">
                {isSingle && <AskedBy />}
              </span>
              <Prose text={question.question} className="font-medium" />
            </div>
            <Options
              options={question.options}
              shown={(index) =>
                question.options[choices.at]?.preview != null
                  ? index === choices.at
                  : given[at]!.labels.includes(question.options[index]!.label)
              }
            >
              {rows}
            </Options>
          </>
        )}
      </Grows>
    </div>
  )
}

/** All there was to answer to a question, and what the user did. */
function Told({ question, answer }: { question: AskedQuestion; answer: string }) {
  const { header, question: asks, options } = question
  const { labels, own } = pickedIn(question, answer)
  return (
    <div className="pb-2">
      {/* Unless the line above says it already. */}
      {(header !== '' || firstLine(asks) !== asks.trim()) && (
        <Prose text={asks} className="pr-4 pb-1.5 pl-11.5" />
      )}
      <Options options={options} shown={(index) => labels.includes(options[index]!.label)}>
        <div>
          {options.map(({ label, description }, index) => {
            const isPicked = labels.includes(label)
            return (
              <div
                key={label}
                className={cn(MARKED, 'py-1 pr-4 pl-4', !isPicked && 'opacity-60')}
                data-state={isPicked ? 'picked' : undefined}
              >
                <span className={FIRST_LINE}>
                  <ChoiceMark
                    number={index + 1}
                    icon={isPicked ? Tick02Icon : undefined}
                    look={isPicked ? FILLED : EMPTY}
                  />
                </span>
                <span className="min-w-0" data-user-text="">
                  <span className={cn('block', LABEL)}>
                    <OptionLabel label={label} />
                  </span>
                  {description !== '' && <span className={cn('block', NOTE)}>{description}</span>}
                </span>
              </div>
            )
          })}
        </div>
      </Options>
      {own !== '' && (
        <div className={cn(MARKED, 'py-1 pr-4 pl-4')}>
          <span className={FIRST_LINE}>
            <ChoiceMark icon={PencilEdit02Icon} look={FILLED} />
          </span>
          <span className={cn(LABEL, 'whitespace-pre-wrap wrap-anywhere')} data-user-text="">
            {own}
          </span>
        </div>
      )}
    </div>
  )
}

/** A question on a line, by what it is about, with the answer it has; a click shows all of it. */
function Question({
  question,
  isSingle,
  answer,
  isOver,
}: {
  question: AskedQuestion
  isSingle: boolean
  /** Empty where it has none. */
  answer: string
  /** Whether it stays as it is. */
  isOver: boolean
}) {
  const [isOpen, setIsOpen] = useState(false)
  const wordsOf = useAnswerWords()
  const isAnswered = answer !== ''
  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="col-span-full grid grid-cols-subgrid not-first:border-t"
      data-testid="chat-question"
      data-state={isAnswered ? 'answered' : 'open'}
    >
      <CollapsibleTrigger
        className={cn(
          'col-span-full grid cursor-pointer grid-cols-subgrid items-center text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
          isSingle ? 'min-h-10' : 'min-h-9',
        )}
      >
        <span className="pl-4.5">
          {isAnswered ? (
            <Icon icon={CheckmarkCircle02Icon} className={cn('size-4', TEXT_COLORS.emerald)} />
          ) : (
            <Icon icon={MessageCircleQuestionMarkIcon} className="size-4 text-muted-foreground" />
          )}
        </span>
        <span className="min-w-0 truncate pr-3 text-muted-foreground" data-user-text="">
          {titleOf(question)}
        </span>
        <span className="flex min-w-0 items-center gap-2 pr-3">
          {(isAnswered || isOver) && (
            <span
              className={cn('min-w-0 truncate', !isAnswered && 'text-muted-foreground')}
              data-user-text={isAnswered ? '' : undefined}
            >
              {wordsOf(question, answer)}
            </span>
          )}
          <Icon
            icon={ArrowDown01Icon}
            className={cn(
              'ml-auto size-3.5 shrink-0 text-muted-foreground transition-[rotate] duration-320 motion-reduce:transition-none',
              isOpen && 'rotate-180',
            )}
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className={cn('col-span-full', UNFOLDS)}>
        <Told question={question} answer={answer} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One of the two sides of the card, which gives way to the other. */
function Side({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <Collapsible open={open} inert={!open}>
      <CollapsibleContent className={UNFOLDS}>{children}</CollapsibleContent>
    </Collapsible>
  )
}

/**
 * What the agent asks the user, as a part of the conversation: the questions
 * with what there is to pick from (see `Asking`), and once that is over, a
 * line for each with what they answered, which shows all of it again.
 */
export function Questions({
  questions,
  answers,
  over,
  elsewhere = false,
  passes = false,
  ask,
  findItem,
}: {
  questions: readonly AskedQuestion[]
  /** What the user answered, as the agent knows it, empty where they did not; `null` before that. */
  answers: readonly string[] | null
  /** Whether the agent goes on without an answer. */
  over: boolean
  /** Whether it waits for the answer in its terminal alone, as it does once Hoot was started anew meanwhile. */
  elsewhere?: boolean
  /** Whether nothing is to be left of them, so that they go as they are. */
  passes?: boolean
  /** `null` while the user is not asked. */
  ask: QuestionsAsk | null
  /** The id of this item in the conversation, for find. */
  findItem?: string
}) {
  /** The last there was to ask, which is in sight as it folds away. */
  const [asked, setAsked] = useState(ask)
  if (ask !== null && ask !== asked) setAsked(ask)
  /** What the user has just answered, which the agent knows a moment later. */
  const [said, setSaid] = useState<{ ask: number; answers: readonly string[] } | null>(null)
  const [wasElsewhere, setWasElsewhere] = useState(elsewhere)
  if (elsewhere && !wasElsewhere) setWasElsewhere(true)
  const arrives = useArrival('questions')
  const isAsked = ask !== null && said?.ask !== ask.id && answers === null && !over
  // Not before the user is asked, here or in the terminal.
  if (asked === null && answers === null && !over && !wasElsewhere) return null
  const isOver = answers !== null || said !== null || over
  const told = answers ?? said?.answers
  return (
    <div
      ref={arrives}
      className={cn(CARD_FRAME, 'text-[0.8125rem]')}
      data-chat-apart=""
      data-testid="chat-questions"
      data-state={isAsked ? 'asks' : isOver ? 'over' : 'open'}
      data-find-item={findItem}
    >
      {asked !== null && (
        <Side open={isAsked || passes}>
          <Asking
            key={asked.id}
            questions={questions}
            ask={asked}
            isAsked={isAsked}
            onAnswer={(given) => {
              setSaid({ ask: asked.id, answers: given ?? questions.map(() => '') })
              asked.onAnswer(given)
            }}
          />
        </Side>
      )}
      {!passes && (
        <Side open={!isAsked}>
          <div className="grid grid-cols-[2.875rem_fit-content(40%)_minmax(0,1fr)]">
            {questions.map((question, index) => (
              <Question
                key={index}
                question={question}
                isSingle={questions.length === 1}
                answer={told?.[index] ?? ''}
                isOver={isOver}
              />
            ))}
          </div>
        </Side>
      )}
    </div>
  )
}

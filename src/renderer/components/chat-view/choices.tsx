import { ArrowRight02Icon, PencilEdit02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { getTool } from '../../../shared/tools'
import { isSubmitKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { chatAsk, chatField, useChatViews } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import { Kbd } from '../ui/kbd'
import { Textarea } from '../ui/textarea'
import { useChatSession } from './chat-session'
import { composes, isAlone, leavesField } from './composer'

/** What gives an agent the user's answer from the keyboard. */
export interface AskAnswer {
  /** Does what is there to be done first, or says no. */
  answer(allow: boolean): void
  /** What a key does that goes through what there is to pick from, or picks; `null` for one that it has no use for, which writes. */
  press?: (event: KeyboardEvent) => (() => void) | null
}

/** How long a click on what has just come is meant for what was there before, in milliseconds. */
const STRAY_MS = 250

/** The same for a key, which is pressed without a look at what it does. */
const STRAY_KEY_MS = 400

/** Has what the agent asks take no clicks that were not meant for it: those as it comes, and the second of a double one, which would answer what took the place of what the first did. */
export function useStrayClicks(): (event: MouseEvent) => void {
  const [came] = useState(() => performance.now())
  return (event) => {
    // Those of the keyboard have no count.
    if (event.detail > 1 || (event.detail === 1 && performance.now() - came < STRAY_MS)) {
      event.stopPropagation()
    }
  }
}

/** Tells whether the user is asked only since just now, so that a key may be meant for what they were at. */
export function useIsNew(isAsked: boolean): () => boolean {
  const since = useRef(0)
  useLayoutEffect(() => {
    if (isAsked) since.current = performance.now()
  }, [isAsked])
  return () => performance.now() - since.current < STRAY_KEY_MS
}

/**
 * Whether the keys are for what the agent asks, which then shows what they
 * are at: they are while no message is written, and once its card has the
 * keyboard, for which that takes `card`. `toKeys` has them be from something
 * in the card that had it.
 */
export function useAskKeys(isAsked: boolean) {
  const { id } = useChatSession()
  const hasMessage = useChatViews(({ drafts }) => (drafts[id] ?? '').trim() !== '')
  const [hasFocus, setHasFocus] = useState(false)
  useLayoutEffect(() => {
    // It is over without an answer from here.
    if (!isAsked && hasFocus) chatField(id)?.focus({ preventScroll: true })
  }, [isAsked, hasFocus, id])
  return {
    takesKeys: isAsked && (!hasMessage || hasFocus),
    // The message box has them where it can, as the first letter of a word that is written with an input method goes there.
    toKeys: () => (hasMessage ? chatAsk(id) : chatField(id))?.focus({ preventScroll: true }),
    card: {
      tabIndex: isAsked ? 0 : undefined,
      onFocus: () => setHasFocus(isAsked),
      onBlur: ({ currentTarget, relatedTarget }: FocusEvent) => {
        if (!currentTarget.contains(relatedTarget)) setHasFocus(false)
      },
    },
  }
}

/** The agent's own mark, in front of what it asks the user, which tells who waits for them; what it does by itself goes without. */
export function AskedBy() {
  const { tool } = useChatSession()
  return (
    <>
      <ToolIcon toolId={tool} className="size-4 shrink-0" />
      <span className="sr-only">{getTool(tool).label}</span>
    </>
  )
}

/** The place of the user's own words among what they can pick from. */
export const OWN = 'own'

/** One of the things the user can pick from as they answer the agent, by its `id` among them. */
export type Choice = { testId?: string } & (
  | {
      id: string
      /** An answer; one of several that can be picked at once; what goes on; or no, as Escape says. */
      kind: 'pick' | 'tick' | 'next' | 'no'
      label: ReactNode
      note?: string
      isPicked?: boolean
      /** Whether it does something yet. */
      isReady?: boolean
    }
  | {
      id: typeof OWN
      kind: 'write'
      /** What is said there while nothing is written. */
      label: string
      text: string
      onWrite: (text: string) => void
    }
)

function isReady(choice: Choice): boolean {
  return choice.kind === 'write' || choice.isReady !== false
}

/** What there is to pick from, and where the keys are in it. */
export interface Choices {
  list: readonly Choice[]
  /** The one the keys are at, or were last. */
  at: number
  /** Whether they are for it, so that it is lit. */
  takesKeys: boolean
  /** What the ids of its elements start with, and that of the one that is lit. */
  uid: string
  lit: string | undefined
  /** Has them at another, by its id, once what `change` does shows. */
  goTo: (id: string, change?: () => void) => void
  /** Takes in the one the pointer is on. */
  point: (id: string) => void
  choose: (index: number) => void
  /** Where the user writes their own words, and what the keys do there. */
  field: RefObject<HTMLTextAreaElement | null>
  onFieldKey: (event: KeyboardEvent<HTMLTextAreaElement>) => void
}

/**
 * What the user can pick from as they answer the agent, as a list in its
 * terminal: the arrow keys go up and down through it, Enter picks what is
 * lit, and a number what has that. What the user writes there gets the
 * keyboard as the keys come to it.
 */
export function useChoices({
  ref,
  isAsked,
  keys: { takesKeys, toKeys },
  list,
  start = '',
  onChoose,
  onConfirm,
  onCancel,
  onTurn,
}: {
  ref: Ref<AskAnswer> | undefined
  isAsked: boolean
  /** Whether the keys are for it, and what has them be (see `useAskKeys`). */
  keys: { takesKeys: boolean; toKeys: () => void }
  list: readonly Choice[]
  /** The one the keys are at first, if not the first. */
  start?: string
  onChoose: (choice: Choice) => void
  /** Does what ⌘↵ does. */
  onConfirm: () => void
  /** Does what Escape does. */
  onCancel: () => void
  /** Goes to what is before it, or after. */
  onTurn?: (way: -1 | 1) => void
}): Choices {
  const uid = useId()
  const [row, setRow] = useState(start)
  const isNew = useIsNew(isAsked)
  const field = useRef<HTMLTextAreaElement>(null)
  const found = list.findIndex((choice) => choice.id === row && isReady(choice))
  const at = found === -1 ? list.findIndex(isReady) : found

  const goTo = (id: string, change?: () => void) => {
    flushSync(() => {
      change?.()
      setRow(id)
    })
    const own = field.current
    if (id !== OWN || own === null) {
      toKeys()
      return
    }
    own.focus()
    own.setSelectionRange(own.value.length, own.value.length)
  }
  const choose = (index: number) => {
    const choice = list[index]!
    if (!isAsked || !isReady(choice)) return
    // It is still to be written.
    if (choice.kind === 'write' && choice.text.trim() === '') goTo(OWN)
    else onChoose(choice)
  }
  const step = (way: -1 | 1) => {
    let to = at
    do to = (to + way + list.length) % list.length
    while (!isReady(list[to]!))
    goTo(list[to]!.id)
  }
  const press = ({ key, repeat }: KeyboardEvent): (() => void) | null => {
    if (!takesKeys) return null
    const picked = /^[1-9]$/.test(key)
      ? Number(key) - 1
      : key === 'Enter' || (key === ' ' && list[at]!.kind === 'tick')
        ? at
        : null
    if (picked !== null) {
      if (list[picked] === undefined) return null
      return () => {
        if (!repeat && !isNew()) choose(picked)
      }
    }
    if (key === 'ArrowUp') return () => step(-1)
    if (key === 'ArrowDown') return () => step(1)
    if (onTurn === undefined) return null
    if (key === 'ArrowLeft') return () => onTurn(-1)
    if (key === 'ArrowRight') return () => onTurn(1)
    return null
  }
  useImperativeHandle(ref, () => ({
    answer(allow) {
      if (allow) onConfirm()
      else onCancel()
    },
    press,
  }))
  return {
    list,
    at,
    takesKeys,
    uid,
    lit: takesKeys ? `${uid}-${list[at]!.id}` : undefined,
    goTo,
    point: (id) => {
      const own = field.current
      if (own === null || document.activeElement !== own) setRow(id)
      // While the user writes, the keys stay with that.
      else if (own.value === '' && id !== OWN) goTo(id)
    },
    choose,
    field,
    onFieldKey: (event) => {
      if (composes(event) || !isAsked) return
      const { key, currentTarget } = event
      const isEmpty = currentTarget.value.trim() === ''
      if (key === 'Escape') {
        // With nothing written, it says no as anywhere else.
        if (isEmpty) return
        toKeys()
      } else if (key === 'Enter' && !event.shiftKey && !event.altKey) {
        if (event.repeat) return
        if (isSubmitKey(event)) onConfirm()
        else if (!isEmpty) choose(at)
      } else {
        // With nothing written, all arrow keys go on from here.
        const isFree = currentTarget.value === '' && isAlone(event) && key.startsWith('Arrow')
        const does = leavesField(event) || isFree ? press(event) : null
        if (does === null) return
        does()
      }
      event.preventDefault()
      event.stopPropagation()
    },
  }
}

/** The text of what there is to pick from, and what is said of it. */
export const LABEL =
  'font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))] text-pretty'
export const NOTE =
  'font-content text-[length:calc(0.8125*var(--content-rem))]/[calc(1.25*var(--content-rem))] text-pretty text-muted-foreground'

/** As high as the first line of that, which what is beside it is in the middle of. */
export const FIRST_LINE = 'flex h-[calc(1.25*var(--content-rem))] shrink-0 items-center'

/** A mark, and what it is of: the columns that all of a card is in. */
export const MARKED = 'grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5'

/** How a mark looks that is lit, or of what is picked, and how any other does. */
export const FILLED = 'border-primary bg-primary text-primary-foreground'
export const EMPTY = 'border-foreground/15 text-muted-foreground'

/** What stands in front of something to pick from: its number, or else what it does, or that it is picked. */
export function ChoiceMark({
  number,
  icon,
  look,
}: {
  number?: number
  icon?: IconSvgElement
  look: string
}) {
  return (
    <span
      className={cn(
        'flex size-5 items-center justify-center rounded-md border font-sans text-[0.6875rem]/none font-medium tabular-nums',
        look,
      )}
    >
      {icon === undefined ? (
        number
      ) : icon === Tick02Icon ? (
        <Icon icon={icon} strokeWidth={2} className="size-3.5" />
      ) : (
        <Icon icon={icon} className="size-3" />
      )}
    </span>
  )
}

/** How a choice looks while it is lit: in red where it says no, else in the color of the interface. */
const LIT = {
  refuses: {
    row: 'data-lit:bg-destructive/8',
    mark: 'border-destructive bg-destructive text-white dark:text-[contrast-color(var(--destructive))]',
  },
  tells: { row: 'data-lit:bg-accent dark:data-lit:bg-foreground/7', mark: FILLED },
} as const

function litAs({ kind }: Choice): (typeof LIT)[keyof typeof LIT] {
  return kind === 'no' ? LIT.refuses : LIT.tells
}

/** The mark of a choice as it is now. */
function Mark({ choice, number, isLit }: { choice: Choice; number: number; isLit: boolean }) {
  if (choice.kind === 'write') {
    return <ChoiceMark icon={PencilEdit02Icon} look={isLit ? FILLED : EMPTY} />
  }
  const { kind, isPicked = false } = choice
  const { mark } = litAs(choice)
  if (kind === 'next') return <ChoiceMark icon={ArrowRight02Icon} look={isLit ? mark : EMPTY} />
  // A box that a tick goes into is not full before that does.
  const litMark = kind === 'tick' ? 'border-foreground/60 text-foreground' : mark
  return (
    <ChoiceMark
      number={number}
      icon={isPicked ? Tick02Icon : undefined}
      look={isPicked ? mark : isLit ? litMark : EMPTY}
    />
  )
}

/** How many answers there are at most before they scroll by themselves. */
const MOST_ROWS = 8

/** What the user can pick from (see `useChoices`): a line for each thing, by its number, with the key that picks it. */
export function ChoiceList({
  choices: { list, at, takesKeys, uid, point, choose, field, onFieldKey },
  question,
  className,
}: {
  choices: Choices
  /** The question that the answers among them are to. */
  question?: string
  className?: string
}) {
  const lit = takesKeys ? at : null
  const body = useRef<HTMLDivElement>(null)
  const before = useRef(lit)
  useEffect(() => {
    const isMoved = lit !== before.current
    before.current = lit
    const row = isMoved ? body.current!.querySelector('[data-lit]') : null
    // One the pointer is on is in sight.
    if (row?.matches(':hover') === false) row.scrollIntoView({ block: 'nearest' })
  }, [lit])

  const goesAlong = lit !== null && list[lit]!.kind !== 'write'
  const rows = list.map((choice, index) => {
    const isLit = index === lit
    const row = {
      id: `${uid}-${choice.id}`,
      className: cn(
        'grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-2.5 rounded-md px-2.5 py-1.75 text-left outline-none disabled:opacity-50',
        // Where the one that is lit goes along with the pointer, that is enough.
        !isLit && !goesAlong && 'not-disabled:hover:bg-accent',
        litAs(choice).row,
      ),
      onMouseMove: () => point(choice.id),
      'data-lit': isLit ? '' : undefined,
      'data-choice': choice.id,
    }
    const mark = (
      <span className={FIRST_LINE}>
        <Mark choice={choice} number={index + 1} isLit={isLit} />
      </span>
    )
    const enter = isLit && (
      <span className={FIRST_LINE}>
        <Kbd aria-hidden>↵</Kbd>
      </span>
    )
    if (choice.kind === 'write') {
      return (
        <label key={choice.id} {...row} className={cn(row.className, 'cursor-text')}>
          {mark}
          <Textarea
            ref={field}
            rows={1}
            className={cn(
              LABEL,
              'block max-h-40 min-h-0 resize-none rounded-none border-0 p-0 focus-visible:ring-0 dark:bg-transparent',
            )}
            placeholder={choice.label}
            aria-label={choice.label}
            value={choice.text}
            // The card has the keyboard for all of them.
            tabIndex={-1}
            onFocus={() => point(OWN)}
            onChange={(event) => choice.onWrite(event.target.value)}
            onKeyDown={onFieldKey}
            data-testid={choice.testId}
          />
          {choice.text.trim() !== '' && enter}
        </label>
      )
    }
    const { kind, note, isPicked } = choice
    const isAnswer = question !== undefined && (kind === 'pick' || kind === 'tick')
    return (
      <button
        key={choice.id}
        type="button"
        {...row}
        className={cn(row.className, 'cursor-pointer')}
        {...(isAnswer && {
          role: kind === 'tick' ? 'checkbox' : 'radio',
          'aria-checked': isPicked,
        })}
        tabIndex={-1}
        disabled={!isReady(choice)}
        onClick={() => choose(index)}
        data-testid={choice.testId}
      >
        {mark}
        <span className="min-w-0" data-user-text={isAnswer ? '' : undefined}>
          <span className={cn('block', LABEL)}>{choice.label}</span>
          {note !== undefined && note !== '' && <span className={cn('block', NOTE)}>{note}</span>}
        </span>
        {kind === 'no' ? (
          <span className={FIRST_LINE}>
            <Kbd aria-hidden>Esc</Kbd>
          </span>
        ) : (
          enter
        )}
      </button>
    )
  })
  const answers = list.filter(({ kind }) => kind === 'pick' || kind === 'tick').length
  return (
    <div ref={body} className={className} onClickCapture={useStrayClicks()}>
      <div
        role={
          question === undefined
            ? undefined
            : list.some(({ kind }) => kind === 'tick')
              ? 'group'
              : 'radiogroup'
        }
        aria-label={question}
        className={cn(answers > MOST_ROWS && 'max-h-80 overflow-y-auto')}
      >
        {rows.slice(0, answers)}
      </div>
      {rows.slice(answers)}
    </div>
  )
}

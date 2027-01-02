import { useImperativeHandle, useState, type Ref } from 'react'
import type { AlwaysAllowed, AskCard, ChatViewAnswer, ToolCall } from '../../../shared/chat-view'
import { firstLine } from '../../../shared/conversation-parts'
import { callSubject, pathIn } from '../../lib/call-words'
import { rich, useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { useArrival } from './arrivals'
import { CARD_FRAME, CardScroll } from './card'
import { useChatSession } from './chat-session'
import { AskedBy, useAskKeys, useIsNew, useStrayClicks, type AskAnswer } from './choices'
import { WholeParts } from './tool-parts'

/** What a call the user is to allow is for, but for a command, which is under it. */
function askedSubject(call: ToolCall, folder: string): string {
  const command = call.parts.find((part) => part.kind === 'command')
  const isUnder = command !== undefined && firstLine(command.text) === call.subject
  return isUnder ? '' : callSubject(call, folder)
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

/** What the ways to answer give the agent. */
const WAYS = {
  deny: { allow: false },
  always: { allow: true, always: true },
  allow: { allow: true },
} satisfies Record<string, ChatViewAnswer>

type Way = keyof typeof WAYS

/** Where the arrow keys go among these, which are in a row. */
const STEPS: Readonly<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
}

/** The button that Enter presses looks as one that has the keyboard. */
const LIT = 'data-lit:border-ring data-lit:ring-3 data-lit:ring-ring/50'

/**
 * What the agent asks to be allowed, at the end of the conversation: all of
 * what it is to do, and under that the ways to answer. Enter presses the one
 * that is lit, which is the main one until the arrow keys go to another; ⌘↵
 * allows it, Escape says no.
 */
export function Approval({
  ref,
  card: { calls, always },
  isAsked,
  agent,
  onAnswer,
}: {
  ref: Ref<AskAnswer> | undefined
  card: Extract<AskCard, { kind: 'approval' }>
  /** Whether the user can still answer it. */
  isAsked: boolean
  /** The subagent that asks, by its type; `null` for the session's own agent. */
  agent: string | null
  onAnswer: (answer: ChatViewAnswer) => void
}) {
  const { chatView } = useMessages()
  const { folder } = useChatSession()
  const { takesKeys, card } = useAskKeys(isAsked)
  const isNew = useIsNew(isAsked)
  const [at, setAt] = useState<Way>('allow')
  if (!takesKeys && at !== 'allow') setAt('allow')
  const lit = takesKeys ? at : null
  const give = (way: Way) => {
    if (isAsked) onAnswer(WAYS[way])
  }
  useImperativeHandle(ref, () => ({
    answer: (allow) => give(allow ? 'allow' : 'deny'),
    press: ({ key, repeat }) => {
      if (!takesKeys) return null
      const step = STEPS[key]
      if (step !== undefined) {
        const row: readonly Way[] =
          always === null ? ['deny', 'allow'] : ['deny', 'always', 'allow']
        return () => setAt(row[row.indexOf(at) + step] ?? at)
      }
      if (key !== 'Enter') return null
      return () => {
        if (!repeat && !isNew()) give(at)
      }
    },
  }))
  const button = (way: Way) => ({
    size: 'sm' as const,
    onClick: () => give(way),
    'data-lit': lit === way ? '' : undefined,
  })
  return (
    <div
      ref={useArrival('approval')}
      role="group"
      {...card}
      className={cn(CARD_FRAME, 'outline-none')}
      data-chat-asks={isAsked ? 'approval' : undefined}
      data-testid="chat-approval"
    >
      <CardScroll className="max-h-90 pr-0 [scrollbar-gutter:auto] before:hidden after:hidden">
        {calls.map((call, index) => (
          <section key={call.id} className="not-first:border-t">
            {/* It stays as what it is about scrolls by. */}
            <div className="sticky top-0 z-2 flex min-w-0 gap-2 bg-card px-3 py-2.5 text-[0.8125rem]/5">
              <span className="mt-0.5 flex size-4 shrink-0">{index === 0 && <AskedBy />}</span>
              <span className="shrink-0 font-medium">{call.name}</span>
              <span className="min-w-0 wrap-anywhere text-muted-foreground" data-user-text="">
                {askedSubject(call, folder)}
              </span>
              {index === 0 && agent !== null && (
                <span
                  className="ml-auto shrink-0 text-xs/5 text-muted-foreground"
                  data-user-text=""
                >
                  {agent}
                </span>
              )}
            </div>
            {call.parts.length > 0 && <WholeParts call={call} className="border-t" />}
          </section>
        ))}
      </CardScroll>
      <div
        className="flex items-end gap-2 border-t py-3 pr-3 pl-1.25"
        onClickCapture={useStrayClicks()}
        data-find-ignore=""
      >
        <Button
          {...button('deny')}
          variant="ghost"
          // It starts where the call does.
          className={cn('px-1.5', LIT)}
          data-testid="chat-ask-cancel"
        >
          {chatView.deny}
          <Kbd aria-hidden>Esc</Kbd>
        </Button>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          {always !== null && (
            <Button
              {...button('always')}
              variant="outline"
              // All of what it allows is in sight, over as many lines as that takes.
              className={cn(
                'h-auto min-h-7 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere',
                LIT,
              )}
              data-testid="chat-ask-always"
            >
              <span className="min-w-0">
                <AlwaysLabel always={always} folder={folder} />
              </span>
            </Button>
          )}
          <Button {...button('allow')} className={LIT} data-testid="chat-ask-confirm">
            <span
              className={cn(
                'transition-[translate] duration-150 motion-reduce:transition-none',
                // In the middle of the button, which keeps the room of the key that it does without.
                lit !== 'allow' && 'translate-x-3',
              )}
            >
              {chatView.allow}
            </span>
            <Kbd
              aria-hidden
              className={cn(
                'bg-primary-foreground/15 text-primary-foreground/70 transition-opacity duration-150',
                lit !== 'allow' && 'opacity-0',
              )}
            >
              ↵
            </Kbd>
          </Button>
        </span>
      </div>
    </div>
  )
}

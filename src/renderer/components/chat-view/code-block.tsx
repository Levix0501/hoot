import { TextWrapIcon } from '@hugeicons/core-free-icons'
import { useMemo, useState } from 'react'
import { lineCount } from '../../../shared/conversation-parts'
import { api } from '../../lib/api'
import { codeBlock, type CodeBlock as Block } from '../../lib/code-blocks'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { CARD_FRAME, CardButton, CardScroll, CopyButton, PartHead, useOnCard } from './card'
import { Code, languageOf, Lines, WRAPS } from './code'
import { Command, CommandButtons } from './command'
import { FileName } from './named'

/** How high code in what the agent writes is at most: 16 lines, as it is there to be read, or less in a low window. */
const WRITTEN_HEIGHT = 'max-h-[min(20rem,40vh)]'

/** How many lines of code show without what it is in, and without their numbers. */
const FEW_LINES = 3

/** The frame of code: a card of its own, or, on a card, a shade of that. */
const frame = (onCard: boolean) =>
  cn(
    'chat-block font-sans not-italic',
    onCard ? 'tool-command overflow-hidden rounded-md' : CARD_FRAME,
  )

/** Commands, which can be written in a terminal. */
function Commands({ text, language }: Extract<Block, { kind: 'command' }>) {
  const onCard = useOnCard()
  return (
    <div className={frame(onCard)} data-command={text} data-testid="chat-code-block">
      <Command text={text} language={language} highest={onCard ? undefined : WRITTEN_HEIGHT}>
        <CommandButtons text={text} />
      </Command>
    </div>
  )
}

/** Any other code, under what it is in, beside the numbers of its lines. A few lines, and what is in no language, have neither. */
function Program({
  block: { text, language, file },
  writing,
}: {
  block: Extract<Block, { kind: 'code' }>
  writing: boolean
}) {
  const { tasks } = useMessages()
  const onCard = useOnCard()
  const [turnedOn, setTurnedOn] = useState(false)
  const count = lineCount(text)
  const isShort = count <= FEW_LINES && file === null
  const wraps = isShort || turnedOn
  const title = file === null ? isShort ? null : language : <FileName path={file} />
  const colors = file === null ? (language?.toLowerCase() ?? null) : languageOf(file)
  const buttons = (
    <>
      {!isShort && (
        <CardButton
          icon={TextWrapIcon}
          label={tasks.changes.wrap}
          pressed={turnedOn}
          onClick={() => setTurnedOn(!turnedOn)}
          testId="chat-wrap"
        />
      )}
      <CopyButton text={text} />
    </>
  )
  const code =
    title === null ? (
      <pre className={cn('tool-code px-3', wraps ? WRAPS : 'w-max min-w-full')}>
        <Code text={text} language={colors} />
      </pre>
    ) : (
      <Lines
        numbers={Array.from({ length: count }, (_, index) => String(index + 1))}
        text={text}
        language={colors}
        behind={onCard ? 'bg-(--fade)' : undefined}
        wraps={wraps}
      />
    )
  if (title === null) {
    return (
      <div
        className={cn(onCard && 'flex items-start', frame(onCard))}
        data-testid="chat-code-block"
      >
        {onCard ? (
          <>
            <div className="min-w-0 flex-1 overflow-x-auto py-2">{code}</div>
            <div className="my-1.5 mr-2.5 flex shrink-0">{buttons}</div>
          </>
        ) : (
          <CardScroll
            showsEnd={writing}
            className={cn('scrollbar-pr-2.5! before:h-2 after:h-2', WRITTEN_HEIGHT)}
          >
            <div className={cn('flex', !wraps && 'w-max min-w-full')}>
              <div className="min-w-0 flex-1">{code}</div>
              {/* As far as the scrollbar, over what scrolls by sideways, which ends before it. */}
              <div className="sticky right-0 z-2 shrink-0 bg-card">
                <div className="sticky top-1.5 -my-0.5 flex">{buttons}</div>
              </div>
            </div>
          </CardScroll>
        )}
      </div>
    )
  }
  return (
    <div className={frame(onCard)} data-testid="chat-code-block">
      <PartHead label={title}>{buttons}</PartHead>
      {onCard ? (
        // The scrollbar is in the room under the lines.
        <div className="overflow-x-scroll pt-1.5">{code}</div>
      ) : (
        <CardScroll showsEnd={writing} className={WRITTEN_HEIGHT}>
          {code}
        </CardScroll>
      )}
    </div>
  )
}

/** Code on lines of its own, by what it `says` it is in, if anything. */
export function CodeBlock({
  says,
  code,
  writing,
}: {
  says: string
  code: string
  /** Whether the agent goes on to write it. */
  writing: boolean
}) {
  const block = useMemo(() => codeBlock(says, code, api.platform === 'win32'), [says, code])
  return block.kind === 'command' ? (
    <Commands {...block} />
  ) : (
    <Program block={block} writing={writing} />
  )
}

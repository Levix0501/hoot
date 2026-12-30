import { ComputerTerminal01Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import type { ToolPart } from '../../../shared/chat-view'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { writeInTerminal } from '../../lib/write-in-terminal'
import { CardButton, CopyButton } from './card'
import { useChatSession } from './chat-session'
import { Code, WRAPS } from './code'

/** What can be done with a command: it can be written in a terminal, for the user to run, or copied. */
export function CommandButtons({ text }: { text: string }) {
  const { card } = useMessages().chatView
  const { id } = useChatSession()
  return (
    <>
      <CardButton
        icon={ComputerTerminal01Icon}
        label={card.openInTerminal}
        onClick={() => void writeInTerminal(id, text)}
        testId="chat-open-in-terminal"
      />
      <CopyButton text={text} label={card.copyCommand} />
    </>
  )
}

/** What stands before a line of a block of commands. */
function Sign({ children }: { children: string }) {
  return (
    <span className="text-muted-foreground/70 select-none" aria-hidden>
      {children}
    </span>
  )
}

/**
 * A command, after the prompt of its shell, with the buttons `children` beside
 * it, under what it is for, as a comment; all of it, or no more than is as
 * high as `highest`, a class, says, where it scrolls by itself, and the
 * buttons stay.
 */
export function Command({
  text,
  language,
  purpose,
  highest,
  children,
}: Omit<Extract<ToolPart, { kind: 'command' }>, 'kind'> & {
  highest?: string
  children?: ReactNode
}) {
  const isSaid = purpose !== undefined
  const scrolls = highest !== undefined
  return (
    <div className="tool-command">
      {isSaid && (
        <div className="tool-code flex gap-2.5 px-3 pt-2">
          <Sign>#</Sign>
          <span
            className={cn('min-w-0 flex-1 text-muted-foreground', WRAPS)}
            data-user-text=""
            data-testid="chat-command-purpose"
          >
            {purpose}
          </span>
        </div>
      )}
      <div
        className={cn(
          'pl-3',
          scrolls
            ? [
                'overflow-y-auto scrollbar-pr-2.5 fade-y-2 [--fade:inherit]!',
                isSaid && 'before:h-1',
                highest,
              ]
            : ['py-2', children ? 'pr-2.5' : 'pr-3', isSaid && 'pt-1'],
        )}
      >
        <div className="tool-code flex items-start gap-2.5">
          <Sign>{language === 'ps1' ? '>' : '$'}</Sign>
          <Code
            text={text}
            language={language === 'ps1' ? 'powershell' : 'bash'}
            className={cn('min-w-0 flex-1', WRAPS)}
          />
          {children && (
            // Over the fades, and no higher than a line is.
            <span
              className={cn(
                '-my-0.5 flex shrink-0',
                scrolls && ['sticky z-2', isSaid ? 'top-0.5' : 'top-1.5'],
              )}
            >
              {children}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

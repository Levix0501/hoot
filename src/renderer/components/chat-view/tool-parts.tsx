import { Fragment, useState, type ReactNode } from 'react'
import type { Thought, ToolCall, ToolPart } from '../../../shared/chat-view'
import { lineCount, perFile } from '../../../shared/conversation-parts'
import type { Messages } from '../../../shared/i18n/messages'
import { isAgentTool } from '../../lib/call-words'
import { withoutColors } from '../../lib/colored-text'
import { useMessages } from '../../lib/messages'
import { numberedLines } from '../../lib/numbered-lines'
import { cn } from '../../lib/utils'
import { LineCounts } from '../tasks/work-changes'
import { useArrival } from './arrivals'
import { CardScroll, CopyButton, PartHead, PARTS_HEIGHT } from './card'
import { Code, Edit, languageOf, Lines, Patch, Printed, WRAPS } from './code'
import { Command, CommandButtons } from './command'
import { FileName } from './named'
import { CallPictures } from './pictures'
import { Prose } from './prose'
import { Nothing, Pages, Todos } from './tool-lists'
import { useShownThought } from './translation'

/** How high a command is at most over what it printed: four lines. */
const COMMAND_HEIGHT = 'max-h-24'

/** A value a tool was given, as text: what is no text itself on one line, unless that is long. */
function valueText(value: unknown): string {
  if (typeof value === 'string') return value
  const line = JSON.stringify(value)
  return line.length <= 80 ? line : JSON.stringify(value, null, 2)
}

/** What a tool was given, each under its name. */
function Input({ input }: { input: Readonly<Record<string, unknown>> }) {
  return (
    <dl
      className={cn(
        'tool-code grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-0.5 pl-3',
        WRAPS,
      )}
      data-user-text=""
    >
      {Object.entries(input)
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => (
          <Fragment key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{valueText(value)}</dd>
          </Fragment>
        ))}
    </dl>
  )
}

/** What the user answered, each under its question, but for a single one that is `said` above the card. */
function Answers({
  answers,
  said,
}: Omit<Extract<ToolPart, { kind: 'answers' }>, 'kind'> & { said: string }) {
  const isSaid = answers.length === 1 && answers[0]!.question.trim() === said
  return (
    <dl className="tool-prose flex flex-col gap-2 px-3 whitespace-pre-line" data-user-text="">
      {answers.map(({ question, answer }) => (
        <div key={question}>
          {!isSaid && <dt className="text-muted-foreground">{question}</dt>}
          <dd>{answer}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A part of a card: what it is called, if it has to be, what can be done with it, and what it shows, if anything. */
interface Shown {
  label: ReactNode
  problem?: string
  buttons?: ReactNode
  body: ReactNode
  showsEnd?: boolean
  /** Whether it goes up to the right edge of the card, as what changed does, whose lines are shaded. */
  wide?: boolean
}

/** What a part of a call shows as. */
function shown(part: ToolPart, call: ToolCall, { card }: Messages['chatView']): Shown {
  /** The file of a call that is about one. */
  const name = call.file === null ? null : <FileName path={call.file} />
  switch (part.kind) {
    case 'command':
      return { label: null, body: <Command {...part} /> }
    case 'code': {
      const { text, name: code } = part
      const numbers = Array.from({ length: lineCount(text) }, (_, index) => String(index + 1))
      return {
        label: name,
        buttons: <CopyButton text={text} />,
        body:
          call.name === 'Write' ? (
            <Edit name={code} before={null} after={text} />
          ) : call.name === 'Delete' ? (
            <Edit name={code} before={text} after={null} />
          ) : (
            <Lines numbers={numbers} text={text} language={languageOf(code)} />
          ),
        wide: call.name === 'Write' || call.name === 'Delete',
      }
    }
    case 'input':
      return { label: card.given, body: <Input input={part.input} /> }
    case 'edit':
      return { label: name, body: <Edit {...part} />, wide: true }
    case 'patch':
      return { label: name, body: <Patch patch={part.patch} />, wide: true }
    case 'output': {
      const { text, failed } = part
      /** The file whose text it is, if it is one's, beside the numbers of its lines, where it has those. */
      const file = call.name === 'Read' && !failed ? call.file : null
      const lines = file === null ? null : numberedLines(text)
      if (file !== null && lines !== null) {
        return {
          label: name,
          buttons: <CopyButton text={lines.text} />,
          body: <Lines {...lines} language={languageOf(file)} />,
        }
      }
      return {
        label: file === null ? card.result : name,
        buttons: <CopyButton text={text} />,
        body:
          call.name === 'WebFetch' && !failed ? (
            <Prose text={text} className="tool-prose px-3" />
          ) : file === null ? (
            <pre className={cn('tool-code px-3 text-foreground/75', WRAPS)} data-user-text="">
              {text}
            </pre>
          ) : (
            <pre className={cn('tool-code px-3', WRAPS)}>
              <Code text={text} language={languageOf(file)} />
            </pre>
          ),
      }
    }
    case 'prose': {
      const isAgent = isAgentTool(call.name)
      const asks = isAgent && part === call.parts[0]
      return {
        label: !isAgent ? null : asks ? card.task : card.answer,
        buttons: isAgent && !asks && <CopyButton text={part.text} />,
        body: (
          <Prose
            text={part.text}
            className={cn('tool-prose px-3', asks && 'text-muted-foreground')}
          />
        ),
      }
    }
    case 'answers':
      return { label: null, body: <Answers answers={part.answers} said={call.subject} /> }
    case 'todos':
      return { label: null, body: <Todos todos={part.todos} /> }
    case 'pages':
      return { label: null, body: <Pages pages={part.pages} /> }
  }
}

/** Whether a part is of the text of the file a call is about. */
function isOfFile({ kind }: ToolPart): boolean {
  return kind === 'code' || kind === 'edit' || kind === 'patch'
}

/**
 * What there is to see of a call: what it did to a file under the name of
 * that, which says it once, and then the rest. Of one of several files that a
 * call changed at once that also tells how many lines it did.
 */
function shownParts(call: ToolCall, isOneOfSeveral: boolean, words: Messages['chatView']): Shown[] {
  const { file, lines, parts } = call
  if (file === null) return parts.map((part) => shown(part, call, words))
  const own = parts.filter(isOfFile).map((part) => shown(part, call, words))
  const rest = parts.filter((part) => !isOfFile(part)).map((part) => shown(part, call, words))
  if (own.length === 0 && !isOneOfSeveral) return rest
  const text: Shown = {
    label: (
      <span className="flex min-w-0 items-center gap-2">
        <FileName path={file} />
        {isOneOfSeveral && lines !== null && <LineCounts {...lines} />}
      </span>
    ),
    buttons: own.length === 1 && own[0]!.buttons,
    body: own.map(({ body }, index) => (
      <div key={index} className="not-first:mt-1.5">
        {body}
      </div>
    )),
    wide: own.some(({ wide }) => wide),
  }
  return [text, ...rest]
}

/** What a command printed, up to its end, or that it did, or has, not yet. */
function output(call: ToolCall, { card }: Messages['chatView']): Shown {
  const printed = call.parts.find((part) => part.kind === 'output')
  const text = printed?.text ?? ''
  const awaited = call.status === 'running' ? card.awaitsOutput : card.noOutput
  return {
    label: card.output,
    problem: printed?.exit === undefined ? undefined : card.exitCode(printed.exit),
    buttons: text !== '' && <CopyButton text={withoutColors(text)} />,
    body:
      text !== '' ? (
        <Printed text={text} />
      ) : (
        call.pictures === undefined && <Nothing>{awaited}</Nothing>
      ),
    showsEnd: true,
  }
}

/** The class of a card whose content goes up to its right edge, or to the scrollbar where it has one. */
const WIDE = 'pr-0 [scrollbar-gutter:auto]'

/** Parts of a card one under the other, which scroll together where they are higher than a card is to be. */
function Parts({ parts }: { parts: readonly Shown[] }) {
  const [only] = parts
  if (only === undefined) return null
  const wide = parts.some((part) => part.wide) && WIDE
  if (parts.length > 1) {
    return (
      <CardScroll
        className={cn(only.label === null ? 'before:h-2.5' : ['before:hidden', PARTS_HEIGHT], wide)}
      >
        {parts.map(({ label, problem, buttons, body }, index) => (
          <section key={index} className={cn(index > 0 && (label === null ? 'mt-2.5' : 'mt-1.5'))}>
            {label !== null && (
              // Its buttons are where those of a head outside of what scrolls are.
              <PartHead
                label={label}
                problem={problem}
                stays
                className={cn(!wide && '-mr-0.5 pr-0')}
              >
                {buttons}
              </PartHead>
            )}
            {body}
          </section>
        ))}
      </CardScroll>
    )
  }
  const { label, problem, buttons, body, showsEnd } = only
  return (
    <>
      {label !== null && (
        <PartHead label={label} problem={problem}>
          {buttons}
        </PartHead>
      )}
      <CardScroll showsEnd={showsEnd} className={cn(label === null && 'before:h-2.5', wide)}>
        {body}
      </CardScroll>
    </>
  )
}

/** Parts of a card, with the pictures the call gave back after the last of them. */
function withPictures(parts: readonly Shown[], call: ToolCall): readonly Shown[] {
  if (call.pictures === undefined) return parts
  const last = parts.at(-1) ?? { label: null, body: null }
  const body = (
    <>
      {last.body}
      <CallPictures call={call} />
    </>
  )
  return [...parts.slice(0, -1), { ...last, body }]
}

/**
 * What there is to see of a call, on the card that holds it: a command over
 * what it printed, or else its parts one under the other, and the pictures it
 * gave back.
 */
export function ToolParts({ call, className }: { call: ToolCall; className?: string }) {
  const { chatView } = useMessages()
  const command = call.parts.find((part) => part.kind === 'command')
  const files = perFile(call)
  const parts =
    command === undefined
      ? [
          ...files.flatMap((each) => shownParts(each, files.length > 1, chatView)),
          // What there is to see of all of them together, such as why it failed.
          ...(files.length > 1 ? call.parts.map((part) => shown(part, call, chatView)) : []),
        ]
      : [
          output(call, chatView),
          ...call.parts
            .filter(({ kind }) => kind !== 'command' && kind !== 'output')
            .map((part) => shown(part, call, chatView)),
        ]
  return (
    <div className={cn('text-foreground', className)} data-command={command?.text}>
      {command !== undefined && (
        <div className="border-b">
          <Command {...command} highest={COMMAND_HEIGHT}>
            <CommandButtons text={command.text} />
          </Command>
        </div>
      )}
      <Parts parts={withPictures(parts, call)} />
    </div>
  )
}

/** All there is to see of a call the user is to allow, one part under the other, however high that is. */
export function WholeParts({ call, className }: { call: ToolCall; className?: string }) {
  const { chatView } = useMessages()
  return (
    <div className={cn('divide-y text-foreground', className)}>
      {call.parts.map((part, index) => (
        <div key={index} className={cn(part.kind !== 'command' && 'py-2')}>
          {part.kind === 'code' ? (
            <pre className={cn('tool-code px-3', WRAPS)}>
              <Code text={part.text} language={languageOf(part.name)} />
            </pre>
          ) : (
            shown(part, call, chatView).body
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * What the agent thought, or, where it still did as this came into sight, the
 * end of it; or that as the user had it translated, and by what.
 */
export function ThoughtText({ thought, className }: { thought: Thought; className?: string }) {
  const [showsEnd] = useState(thought.status === 'running')
  const { text, by } = useShownThought(thought)
  return (
    <div className={className}>
      <CardScroll showsEnd={showsEnd} className="before:h-2.5">
        <div ref={useArrival(by === null ? 'thought' : 'translation')}>
          <Prose text={text} className="thought-prose px-3" />
          {by !== null && (
            <p className="px-3 pt-2 text-[0.6875rem]/4 text-muted-foreground/70">{by}</p>
          )}
        </div>
      </CardScroll>
    </div>
  )
}

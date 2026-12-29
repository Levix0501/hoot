import {
  AlertCircleIcon,
  ArrowRight01Icon,
  BotIcon,
  Clock01Icon,
  ComputerTerminal01Icon,
  Delete02Icon,
  Edit03Icon,
  FileTextIcon,
  Folder01Icon,
  Image01Icon,
  InternetIcon,
  ListTodoIcon,
  MessageCircleQuestionMarkIcon,
  SearchIcon,
  SparklesIcon,
  Wrench01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { getFiletypeFromFileName, type FileContents } from '@pierre/diffs'
import { MultiFileDiff, PatchDiff, type FileDiffOptions } from '@pierre/diffs/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ToolCall, ToolPart } from '../../../shared/chat-view'
import { colorCode } from '../../lib/code-colors'
import { translateDiff } from '../../lib/code-words'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import scrollbarCss from '../../scrollbars.css?inline'
import { Icon } from '../icon'
import { LineCounts } from '../tasks/work-changes'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { ToolPictures } from './pictures'
import { Prose } from './prose'

/** The icons of the tools, by the names their calls have; the wrench for the others. */
const ICONS: Readonly<Record<string, IconSvgElement | undefined>> = {
  Bash: ComputerTerminal01Icon,
  PowerShell: ComputerTerminal01Icon,
  Shell: ComputerTerminal01Icon,
  Script: ComputerTerminal01Icon,
  Read: FileTextIcon,
  List: Folder01Icon,
  'External directory': Folder01Icon,
  Edit: Edit03Icon,
  MultiEdit: Edit03Icon,
  Write: Edit03Icon,
  NotebookEdit: Edit03Icon,
  Delete: Delete02Icon,
  Glob: SearchIcon,
  Find: SearchIcon,
  Grep: SearchIcon,
  Search: SearchIcon,
  WebSearch: SearchIcon,
  'Web search': SearchIcon,
  WebFetch: InternetIcon,
  Network: InternetIcon,
  'View image': Image01Icon,
  'Generate image': Image01Icon,
  Wait: Clock01Icon,
  Plan: ListTodoIcon,
  Agent: BotIcon,
  Task: BotIcon,
  Skill: SparklesIcon,
  TodoWrite: ListTodoIcon,
  TaskCreate: ListTodoIcon,
  TaskUpdate: ListTodoIcon,
  ExitPlanMode: ListTodoIcon,
  AskUserQuestion: MessageCircleQuestionMarkIcon,
}

/** The icon of a tool, by its name. */
export function ToolIcon({ name, className }: { name: string; className?: string }) {
  return (
    <Icon
      icon={ICONS[name] ?? Wrench01Icon}
      className={cn('size-4 shrink-0', className)}
      aria-hidden
    />
  )
}

/** The path of a file, from the session's folder on where it is in it. */
export function pathIn(folder: string, file: string): string {
  const inFolder = file.startsWith(folder) && /^[\\/]/.test(file.slice(folder.length))
  return inFolder ? file.slice(folder.length + 1) : file
}

/** What a call is for on one line: what it says, or its file. */
export function callSubject({ subject, file }: ToolCall, folder: string): string {
  return file === null || subject !== file ? subject : pathIn(folder, file)
}

/** Code a tool was given, in the colors of its language, which `name`, a file's, tells. */
function Code({ text, name }: { text: string; name: string }) {
  const code = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    code.current!.textContent = text
    colorCode(code.current!, getFiletypeFromFileName(name))
  }, [text, name])
  return (
    <pre className="chat-code max-h-80 fade-y-2.5">
      <code ref={code} data-user-text="" />
    </pre>
  )
}

const DIFF_CSS = `
${scrollbarCss}
:host,
pre {
  --diffs-font-family: var(--code-font-family);
  --diffs-font-size: var(--chat-code-font-size);
  --diffs-line-height: var(--chat-code-line-height);
  --diffs-light-bg: var(--background) !important;
  --diffs-dark-bg: var(--background) !important;
  --diffs-addition-color-override: var(--changes-added);
  --diffs-deletion-color-override: var(--changes-removed);
}
`

const DIFF_OPTIONS: FileDiffOptions<undefined, undefined> = {
  theme: { dark: 'pierre-dark', light: 'pierre-light' },
  themeType: 'system',
  diffStyle: 'unified',
  diffIndicators: 'bars',
  lineDiffType: 'word-alt',
  hunkSeparators: 'simple',
  overflow: 'wrap',
  disableFileHeader: true,
  unsafeCSS: DIFF_CSS,
  onPostRender: translateDiff,
}

/** The same for lines whose numbers nobody told. */
const EDIT_OPTIONS: FileDiffOptions<undefined, undefined> = {
  ...DIFF_OPTIONS,
  disableLineNumbers: true,
}

/** Lines from somewhere in a file, the last one ended like the others: a diff says of one without an end that the file has none. */
function wholeLines(text: string): string {
  return text === '' || text.endsWith('\n') ? text : `${text}\n`
}

function Edit({ name, before, after }: { name: string; before: string; after: string }) {
  // New objects only when the text changes: the diff is worked out again for new ones.
  const oldFile = useMemo<FileContents>(
    () => ({ name, contents: wholeLines(before) }),
    [name, before],
  )
  const newFile = useMemo<FileContents>(
    () => ({ name, contents: wholeLines(after) }),
    [name, after],
  )
  return (
    <MultiFileDiff oldFile={oldFile} newFile={newFile} options={EDIT_OPTIONS} disableWorkerPool />
  )
}

/** What a tool was given, or gave. */
function Part({ part }: { part: ToolPart }) {
  switch (part.kind) {
    case 'code':
      return <Code text={part.text} name={part.name} />
    case 'edit':
    case 'patch':
      return (
        <div className="max-h-96 overflow-auto rounded-lg border fade-y-3 before:-mb-3 after:-mt-3">
          {part.kind === 'edit' ? (
            <Edit name={part.name} before={part.before} after={part.after} />
          ) : (
            <PatchDiff patch={part.patch} options={DIFF_OPTIONS} disableWorkerPool />
          )}
        </div>
      )
    case 'output':
      return (
        <pre
          className={cn('chat-code max-h-80 fade-y-2.5', part.failed && 'text-destructive')}
          data-user-text=""
        >
          {part.text}
        </pre>
      )
    case 'prose':
      return (
        <Prose
          text={part.text}
          className="max-h-96 overflow-auto rounded-lg border px-3 fade-y-3"
        />
      )
    case 'answers':
      return (
        <dl className="flex flex-col gap-2 rounded-lg border p-3 text-sm" data-user-text="">
          {part.answers.map(({ question, answer }) => (
            <div key={question}>
              <dt className="text-muted-foreground">{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      )
  }
}

/** What there is to see of a call, one part under the other. */
export function ToolParts({ parts }: { parts: readonly ToolPart[] }) {
  return (
    <div className="flex flex-col gap-2">
      {parts.map((part, index) => (
        <Part key={index} part={part} />
      ))}
    </div>
  )
}

const ROW =
  'flex h-7 w-full min-w-0 items-center gap-2 text-left text-[0.8125rem] text-muted-foreground'

/** The tools whose calls say what they are without their names: a question, and a plan. */
const NAMELESS = new Set(['AskUserQuestion', 'ExitPlanMode'])

/**
 * A call on one line: its tool, what it is for, and what it did; a click
 * opens and closes what there is to see of it. The pictures it gave back show
 * without that.
 */
function CallRow({
  sessionId,
  call,
  folder,
}: {
  sessionId: string
  call: ToolCall
  folder: string
}) {
  const t = useMessages()
  const subject = callSubject(call, folder)
  const line = (
    <>
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center',
          call.status === 'running' && 'animate-pulse text-foreground motion-reduce:animate-none',
        )}
      >
        <ToolIcon name={call.name} className="size-3.5" />
      </span>
      {(subject === '' || !NAMELESS.has(call.name)) && (
        <span className="shrink-0 text-foreground/80">{call.name}</span>
      )}
      <span className="min-w-0 truncate" data-user-text="">
        {subject}
      </span>
      {call.lines !== null && <LineCounts {...call.lines} className="text-xs" />}
      {call.status === 'failed' && (
        <Icon
          icon={AlertCircleIcon}
          className="size-3.5 shrink-0 text-destructive"
          aria-label={t.chatView.failed}
        />
      )}
    </>
  )
  const pictures = call.pictures !== undefined && (
    <ToolPictures
      sessionId={sessionId}
      call={call.id}
      count={call.pictures}
      alt={subject || call.name}
    />
  )
  if (call.parts.length === 0) {
    return (
      <div data-testid="chat-call" data-status={call.status}>
        <div className={ROW}>{line}</div>
        {pictures}
      </div>
    )
  }
  return (
    <Collapsible data-testid="chat-call" data-status={call.status}>
      <CollapsibleTrigger
        className={cn(
          ROW,
          'group/call cursor-pointer rounded-md outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        )}
      >
        {line}
        <Icon
          icon={ArrowRight01Icon}
          className="size-3.5 shrink-0 opacity-0 transition-[rotate,opacity] group-hover/call:opacity-100 group-focus-visible/call:opacity-100 group-data-panel-open/call:rotate-90 group-data-panel-open/call:opacity-100"
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1 pb-2 pl-6">
        <ToolParts parts={call.parts} />
      </CollapsibleContent>
      {pictures}
    </Collapsible>
  )
}

/** How many of a run of calls show until the user asks for the others: the last ones. */
const SHOWN_CALLS = 4

/** The calls an agent made one after the other: a long run shows the last ones, and how many came before. */
export function ToolCalls({
  sessionId,
  calls,
  folder,
}: {
  sessionId: string
  calls: readonly ToolCall[]
  folder: string
}) {
  const t = useMessages()
  const [all, setAll] = useState(false)
  // Never one alone, whose own line would take no more room.
  const folded = all || calls.length <= SHOWN_CALLS + 1 ? 0 : calls.length - SHOWN_CALLS
  return (
    <div className="flex min-w-0 flex-col">
      {folded > 0 && (
        <button
          type="button"
          className={cn(
            ROW,
            'cursor-pointer rounded-md outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
          )}
          onClick={() => setAll(true)}
          data-testid="chat-earlier-calls"
        >
          <span className="flex size-4 shrink-0 items-center justify-center">
            <Icon icon={ArrowRight01Icon} className="size-3.5" aria-hidden />
          </span>
          {t.chatView.earlierCalls(folded)}
        </button>
      )}
      {calls.slice(folded).map((call) => (
        <CallRow key={call.id} sessionId={sessionId} call={call} folder={folder} />
      ))}
    </div>
  )
}

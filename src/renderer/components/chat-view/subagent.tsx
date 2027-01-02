import {
  AlertCircleIcon,
  ArrowRight01Icon,
  CancelCircleIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { useMemo } from 'react'
import type { ChatViewSubagent, ChatViewTool, ToolCall } from '../../../shared/chat-view'
import { claudeItems } from '../../../shared/claude-conversation'
import { callWords } from '../../lib/call-words'
import { stepTimeText, timeOf, useElapsed } from '../../lib/elapsed'
import { useMessages } from '../../lib/messages'
import { unmarked } from '../../lib/plain-markdown'
import {
  currentCall,
  isThought,
  purposeOf,
  thoughtTitle,
  withSteps,
  type Step,
} from '../../lib/steps'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { shortModelLabel, useSubagentRecord } from '../../store/subagent-records'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import { Spinner } from '../ui/spinner'
import { useArrival } from './arrivals'

/** Extracts the first readable non-code line from Markdown text for a one-line card summary. */
export function subagentPreviewLine(markdown: string): string {
  const lines: string[] = []
  let hitBlock = false
  for (const raw of markdown.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed === '') continue
    if (trimmed.startsWith('```') || trimmed.startsWith('|') || trimmed.startsWith('---')) {
      if (lines.length > 0) {
        hitBlock = true
        break
      }
      continue
    }
    const line = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
    const clean = unmarked(line).trim()
    if (clean === '') continue
    lines.push(clean)
    if (lines.length === 2 || clean.length >= 24) break
  }
  if (lines.length === 0) return ''
  if (lines.length === 1 || lines[0]!.length >= 24) {
    return hitBlock ? lines[0]!.replace(/[:：]$/, '') : lines[0]!
  }
  const sep = /[:：]$/.test(lines[0]!) ? ' ' : ' — '
  return `${lines[0]!}${sep}${lines[1]!}`
}

/** Pulls the prompt and final answer (or failure output) from a subagent tool call's parts. */
export function subagentTexts(call: ToolCall): { prompt: string; answer: string } {
  const prose = call.parts.filter(
    (part): part is { kind: 'prose'; text: string } => part.kind === 'prose',
  )
  const failedOutput = call.parts.find(
    (part): part is { kind: 'output'; text: string; failed: boolean } =>
      part.kind === 'output' && part.failed,
  )
  const anyOutput = call.parts.find(
    (part): part is { kind: 'output'; text: string; failed: boolean } => part.kind === 'output',
  )
  return {
    prompt: prose[0]?.text ?? '',
    answer: prose[1]?.text ?? failedOutput?.text ?? anyOutput?.text ?? '',
  }
}

/** Summarizes the latest step inside a subagent's own conversation for the card's live description. */
function latestActivityLine(
  record: ChatViewSubagent | null,
  folder: string,
  running: boolean,
  messages: ReturnType<typeof useMessages>['chatView'],
): string {
  if (record === null || record.rows.length === 0) return ''
  const items = withSteps([], claudeItems(record.rows, running))
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!
    if (item.kind === 'steps') {
      const latest: Step | null =
        item.steps.findLast((s) => s.status === 'running') ??
        currentCall(item.steps) ??
        item.steps.at(-1) ??
        null
      if (latest === null) continue
      if (isThought(latest)) {
        const title = thoughtTitle(latest)
        return title === '' ? messages.thinks : `${messages.thinks} ${title}`
      }
      const purpose = purposeOf(latest)
      if (purpose !== '') return purpose
      const { verb, what, more } = callWords(latest, folder)
      if (verb === null) return [what, more].filter(Boolean).join(' ')
      if (verb === 'agent') return `${messages.subagent} ${what}`.trim()
      const say = (latest.status === 'running' ? messages.doing : messages.did)[verb]
      if (typeof say === 'string') return [say, more].filter(Boolean).join(' ')
      return say(what).join('').trim()
    }
    if (item.kind === 'prose') {
      const preview = subagentPreviewLine(item.text)
      if (preview !== '') return preview
    }
  }
  return ''
}

/** Status icon for a subagent card: emerald check, destructive alert, muted stop, or spinner. */
export function SubagentStatusIcon({
  status,
  stopped,
  className,
}: {
  status: ToolCall['status']
  stopped?: boolean
  className?: string
}) {
  if (status === 'running') {
    return <Spinner className={cn('size-3 text-muted-foreground', className)} />
  }
  if (status === 'failed') {
    return (
      <Icon
        icon={AlertCircleIcon}
        className={cn('size-3.5 shrink-0', TEXT_COLORS.destructive, className)}
      />
    )
  }
  if (stopped) {
    return (
      <Icon
        icon={CancelCircleIcon}
        className={cn('size-3 shrink-0 text-muted-foreground', className)}
      />
    )
  }
  return (
    <Icon icon={Tick02Icon} className={cn('size-3 shrink-0', TEXT_COLORS.emerald, className)} />
  )
}

/** Live or final elapsed time for a subagent, updating in place. */
export function SubagentElapsed({
  began,
  ended,
  running,
  className,
}: {
  began?: number
  ended?: number
  running: boolean
  className?: string
}) {
  const step = useMemo(
    () => ({
      id: 'subagent-time',
      text: '',
      status: running ? ('running' as const) : ('done' as const),
      began,
      ended,
    }),
    [began, ended, running],
  )
  const elapsed = useElapsed(timeOf([step], running ? (began ?? 0) : null), true)
  if (elapsed < (running ? 100 : 1)) return null
  return (
    <span className={cn('shrink-0 tabular-nums', className)}>{stepTimeText(elapsed, running)}</span>
  )
}

function SubagentRowCard({
  sessionId,
  tool,
  call,
  folder,
  onOpen,
}: {
  sessionId: string
  tool: ChatViewTool
  call: ToolCall
  folder: string
  onOpen: () => void
}) {
  const { chatView } = useMessages()
  const record = useSubagentRecord(sessionId, tool, call, false)
  const title = unmarked(call.subject) || chatView.subagent
  const { prompt, answer } = useMemo(() => subagentTexts(call), [call])
  const running = call.status === 'running'
  const failed = call.status === 'failed'
  const stopped = call.subagent?.stopped === true
  const model = shortModelLabel(call.subagent?.model ?? record?.model)
  const toolCalls =
    call.subagent?.toolCalls ??
    (record !== null && record.toolCalls > 0 ? record.toolCalls : undefined)
  const began = call.began ?? record?.began
  const ended = running ? undefined : (call.ended ?? record?.ended)

  const liveLine = useMemo(
    () => (running ? latestActivityLine(record, folder, true, chatView) : ''),
    [running, record, folder, chatView],
  )
  const desc = running
    ? liveLine || subagentPreviewLine(prompt)
    : subagentPreviewLine(answer) ||
      (!failed ? latestActivityLine(record, folder, false, chatView) : '')

  const metaParts: string[] = []
  if (model !== '') metaParts.push(model)
  if (toolCalls !== undefined && toolCalls > 0) metaParts.push(chatView.subagentTools(toolCalls))
  const hasElapsed = began !== undefined && (running || (ended !== undefined && ended - began >= 1))

  return (
    <button
      ref={useArrival(`subagent:${call.id}`)}
      type="button"
      onClick={onOpen}
      className="group/subagent flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] border bg-card pr-3 pl-3.5 text-left text-[0.8125rem] shadow-xs/5 outline-none hover:bg-accent/55 focus-visible:ring-3 focus-visible:ring-ring/50"
      data-testid="chat-subagent-card"
      data-status={call.status}
    >
      <ToolIcon toolId={tool} className="size-4 shrink-0" />
      <span
        className={cn(
          'min-w-0 truncate font-medium text-foreground',
          desc !== '' ? 'flex-1 @lg/conversation:max-w-[50%] @lg/conversation:flex-none' : 'flex-1',
        )}
        data-user-text=""
      >
        {title}
      </span>
      {desc !== '' && (
        <span
          className={cn(
            'hidden min-w-0 flex-1 truncate @lg/conversation:inline',
            failed ? TEXT_COLORS.destructive : 'text-muted-foreground',
          )}
          data-user-text=""
        >
          {desc}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
        <span className="hidden items-center gap-1.5 @md/conversation:inline-flex">
          {metaParts.map((part, index) => (
            <span key={part} className="inline-flex items-center gap-1.5">
              {index > 0 && <span aria-hidden>·</span>}
              <span>{part}</span>
            </span>
          ))}
          {metaParts.length > 0 && hasElapsed && <span aria-hidden>·</span>}
          <SubagentElapsed began={began} ended={ended} running={running} />
        </span>
        <span className="grid w-4 shrink-0 place-items-center">
          <SubagentStatusIcon status={call.status} stopped={stopped} />
        </span>
        <Icon
          icon={ArrowRight01Icon}
          className="size-4 shrink-0 text-muted-foreground/60 group-hover/subagent:text-foreground"
        />
      </span>
    </button>
  )
}

/** One or more subagent calls stacked as single-row cards; clicking opens the subagent view in place. */
export function SubagentCards({
  sessionId,
  tool,
  calls,
  folder,
  onOpen,
}: {
  sessionId: string
  tool: ChatViewTool
  calls: readonly ToolCall[]
  folder: string
  onOpen: (callId: string) => void
}) {
  return (
    <div className="flex flex-col gap-1.5" data-chat-apart="" data-testid="chat-subagents">
      {calls.map((call) => (
        <SubagentRowCard
          key={call.id}
          sessionId={sessionId}
          tool={tool}
          call={call}
          folder={folder}
          onOpen={() => onOpen(call.id)}
        />
      ))}
    </div>
  )
}

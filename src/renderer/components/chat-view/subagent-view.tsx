import { ArrowLeft02Icon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef } from 'react'
import type { ChatViewTool, ToolCall } from '../../../shared/chat-view'
import { claudeItems } from '../../../shared/claude-conversation'
import type { Messages } from '../../../shared/i18n/messages'
import { formatFewTokens } from '../../lib/info-bar'
import { useMessages } from '../../lib/messages'
import { unmarked } from '../../lib/plain-markdown'
import { withSteps } from '../../lib/steps'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { shortModelLabel, useSubagentRecord } from '../../store/subagent-records'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Arrivals } from './arrivals'
import { CopyButton } from './card'
import { Notice } from './notice'
import { Prose } from './prose'
import { Steps } from './steps'
import { SubagentElapsed, SubagentStatusIcon, subagentTexts } from './subagent'

type SubagentRoleKey = keyof Messages['chatView']['subagentRoles']

const BUILTIN_SUBAGENT_ROLES: Readonly<Record<string, SubagentRoleKey>> = {
  'general-purpose': 'general',
  general: 'general',
  default: 'general',
  explore: 'explore',
  explorer: 'explore',
  plan: 'plan',
  planner: 'plan',
  fork: 'fork',
  research: 'research',
  researcher: 'research',
  worker: 'worker',
  'claude-code-guide': 'guide',
  guide: 'guide',
  'statusline-setup': 'statusline',
}

function subagentRoleLabel(
  raw: string | undefined,
  roles: Messages['chatView']['subagentRoles'],
): string {
  const trimmed = raw?.trim() ?? ''
  if (trimmed === '') return ''
  const key = BUILTIN_SUBAGENT_ROLES[trimmed.toLowerCase()]
  return key === undefined ? trimmed : roles[key]
}

/** Prompt card at the top of the subagent view, always expanded. */
function TaskPrompt({ text }: { text: string }) {
  const { chatView } = useMessages()
  return (
    <div
      className="overflow-hidden rounded-lg border bg-muted/40"
      data-testid="chat-subagent-prompt"
    >
      <div className="flex items-center gap-1.5 px-3 py-1.5">
        <span className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
          {chatView.card.task}
        </span>
        <CopyButton text={text} />
      </div>
      <div className="border-t border-border/60 px-3 py-2">
        <Prose text={text} className="tool-prose text-foreground/90" />
      </div>
    </div>
  )
}

/**
 * In-place subagent view inside the left session pane: header with back button,
 * task prompt, full internal steps/replies when available, and the final answer.
 */
export function SubagentView({
  sessionId,
  tool,
  call,
  folder,
  onBack,
}: {
  sessionId: string
  tool: ChatViewTool
  call: ToolCall
  folder: string
  onBack: () => void
}) {
  const { chatView } = useMessages()
  const rootRef = useRef<HTMLDivElement>(null)
  const record = useSubagentRecord(sessionId, tool, call, true)
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
  }, [])
  const title = unmarked(call.subject) || chatView.subagent
  const { prompt, answer } = useMemo(() => subagentTexts(call), [call])
  const running = call.status === 'running'
  const failed = call.status === 'failed'
  const stopped = call.subagent?.stopped === true

  const role = subagentRoleLabel(call.subagent?.type ?? record?.type, chatView.subagentRoles)
  const model = shortModelLabel(call.subagent?.model ?? record?.model)
  const toolCalls =
    call.subagent?.toolCalls ??
    (record !== null && record.toolCalls > 0 ? record.toolCalls : undefined)
  const tokens = call.subagent?.tokens
  const began = call.began ?? record?.began
  const ended = running ? undefined : (call.ended ?? record?.ended)

  const hasElapsed = began !== undefined && (running || (ended !== undefined && ended - began >= 1))

  const subtitle = [
    role,
    model,
    toolCalls !== undefined && toolCalls > 0 ? chatView.subagentTools(toolCalls) : '',
    tokens !== undefined && tokens > 0 ? chatView.now.tokens(formatFewTokens(tokens)) : '',
  ]
    .filter(Boolean)
    .join(' · ')

  const innerItems = useMemo(() => {
    if (record === null || record.rows.length === 0) return []
    return withSteps([], claudeItems(record.rows, running))
  }, [record, running])

  // Avoid showing the final answer twice if the child transcript already ends with the same prose.
  const lastInnerProse = innerItems.findLast((item) => item.kind === 'prose')
  const answerAlreadyShown =
    answer !== '' &&
    lastInnerProse?.kind === 'prose' &&
    lastInnerProse.text.trim() === answer.trim()

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col bg-background outline-none"
      data-testid="chat-subagent-view"
    >
      {/* Top navigation bar */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                onClick={onBack}
                aria-label={chatView.back}
                data-testid="chat-subagent-back"
              >
                <Icon icon={ArrowLeft02Icon} className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">
            {chatView.back}
            <Kbd>Esc</Kbd>
          </TooltipContent>
        </Tooltip>
        <SubagentStatusIcon status={call.status} stopped={stopped} className="size-3.5" />
        <div
          className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium text-foreground"
          data-user-text=""
        >
          {title}
        </div>
        {(subtitle !== '' || hasElapsed) && (
          <div className="flex max-w-[55%] shrink items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            {subtitle !== '' && <span className="truncate">{subtitle}</span>}
            {subtitle !== '' && hasElapsed && (
              <span className="shrink-0" aria-hidden>
                ·
              </span>
            )}
            <SubagentElapsed began={began} ended={ended} running={running} />
          </div>
        )}
      </div>

      {/* Scrollable subagent conversation */}
      <Arrivals ready>
        <div className="@container/conversation relative min-h-0 flex-1 fade-y-4 before:hidden after:absolute after:inset-x-5">
          <div className="isolate size-full overflow-y-auto scrollbar-gutter-both">
            <div className="mx-auto flex w-full max-w-187 flex-col gap-3 px-2.5 pt-4 pb-8">
              {prompt.trim() !== '' && <TaskPrompt text={prompt} />}

              {innerItems.map((item, index) => {
                const isLast = index === innerItems.length - 1
                switch (item.kind) {
                  case 'steps':
                    return (
                      <Steps
                        key={item.id}
                        steps={item.steps}
                        folder={folder}
                        status={isLast && running ? 'busy' : 'idle'}
                        since={began ?? null}
                      />
                    )
                  case 'subagents':
                    return (
                      <Steps
                        key={item.id}
                        steps={item.calls}
                        folder={folder}
                        status={isLast && running ? 'busy' : 'idle'}
                        since={began ?? null}
                      />
                    )
                  case 'message':
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border bg-muted/40 px-3 py-2"
                        data-chat-apart=""
                      >
                        <Prose text={item.text} className="tool-prose text-foreground/90" />
                      </div>
                    )
                  case 'prose':
                    return (
                      <div key={item.id} data-chat-apart="">
                        <Prose text={item.text} />
                      </div>
                    )
                  case 'notice':
                    return (
                      <Notice
                        key={item.id}
                        level={item.level}
                        text={item.text}
                        detail={item.detail}
                      />
                    )
                  case 'note':
                    return (
                      <p key={item.id} className="text-[0.8125rem] text-muted-foreground">
                        {item.text}
                      </p>
                    )
                  case 'compacted':
                    return (
                      <p
                        key={item.id}
                        className="flex w-full items-center gap-3 py-1 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
                      >
                        {chatView.compacted}
                      </p>
                    )
                  case 'stopped':
                    return (
                      <p
                        key={item.id}
                        className="flex w-full items-center gap-3 py-1 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
                      >
                        {chatView.stopped}
                      </p>
                    )
                  default:
                    return null
                }
              })}

              {answer.trim() !== '' && !answerAlreadyShown && (
                <div
                  className="flex flex-col gap-1.5"
                  data-chat-apart=""
                  data-testid="chat-subagent-answer"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'text-xs font-medium',
                        failed ? TEXT_COLORS.destructive : 'text-muted-foreground',
                      )}
                    >
                      {failed ? chatView.failed : chatView.card.answer}
                    </span>
                    <CopyButton text={answer} />
                  </div>
                  <Prose text={answer} />
                </div>
              )}

              {running && innerItems.length === 0 && (
                <div className="flex items-center gap-2 py-1 text-[0.78125rem] text-muted-foreground">
                  <Spinner className="size-3.5" />
                  <span>{chatView.now.working}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </Arrivals>
    </div>
  )
}

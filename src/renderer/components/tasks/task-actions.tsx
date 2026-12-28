import { ArrowDown01Icon, BotIcon, PlayIcon } from '@hugeicons/core-free-icons'
import type { RefObject } from 'react'
import { agentTitleText } from '../../../shared/agent-models'
import { useAgentChoices, usePickedAgent } from '../../lib/agent-choices'
import { useMessages } from '../../lib/messages'
import { MODIFIER_KEYS } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { draftOn, useNewTask } from '../../store/new-task-store'
import { canQueue, draftProject } from '../../store/task-draft'
import { AgentTitleInline } from '../agent-title'
import { Icon } from '../icon'
import { MarkedAgentIcon } from '../provider-icon'
import { SubmitKeys } from '../submit-hint'
import { Button } from '../ui/button'
import { AgentMenu } from './agent-menu'
import { ROW } from './new-task-rows'

/**
 * The agent that is to work on the task, picked among those set up on the
 * Agents page, or without any, what opens that page.
 */
export function AssigneeRow() {
  const t = useMessages()
  const agent = usePickedAgent(useNewTask((state) => state.assignee))
  const showSettings = useAppStore((state) => state.showSettings)
  if (!agent) {
    return (
      <Button
        variant="ghost"
        className={cn(ROW, 'text-muted-foreground')}
        disabled={agent === undefined}
        onClick={() => showSettings('agents')}
        data-testid="new-task-assignee-setup"
      >
        <Icon icon={BotIcon} />
        <span className="truncate">
          {agent === undefined ? t.common.checking : t.common.setUpAgent}
        </span>
      </Button>
    )
  }
  return (
    <AgentMenu
      agentId={agent.id}
      onPick={(id) => useNewTask.getState().setAssignee(id)}
      trigger={
        <Button
          variant="ghost"
          className={ROW}
          aria-label={t.common.agentIs(agentTitleText(agent, agent.name))}
          data-testid="new-task-assignee"
          data-agent={agent.id}
        />
      }
      testId="new-task-assignee"
    >
      <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className="size-4" />
      <AgentTitleInline model={agent.model} effort={agent.effort} fallback={agent.name} />
      <Icon icon={ArrowDown01Icon} className="ml-auto size-3.5 text-muted-foreground opacity-50" />
    </AgentMenu>
  )
}

/**
 * What hands on the task on the page of the project `pageId`, once it has a
 * title and a project: Start (`onStart`), to its agent at once, and Add to
 * queue (`onQueue`), its button `queueButton`, with the keys that press it,
 * unless the room is short.
 */
export function TaskActions({
  pageId,
  onStart,
  onQueue,
  queueButton,
}: {
  pageId: number
  onStart(): void
  onQueue(): void
  queueButton: RefObject<HTMLButtonElement | null>
}) {
  const t = useMessages()
  const draft = useNewTask((state) => draftOn(state, pageId))
  const placed = useAppStore((state) => draftProject(pageId, draft, state.projects) !== null)
  const ready = placed && canQueue(draft)
  const checking = useAgentChoices() === null
  const disabled = !ready || checking
  return (
    <div className="mx-2.5 flex gap-2">
      <Button
        variant="outline"
        size="lg"
        className="rounded-xl"
        disabled={disabled}
        aria-keyshortcuts={`Alt+${MODIFIER_KEYS.submitAriaShortcut}`}
        onClick={onStart}
        data-testid="new-task-start"
      >
        <Icon icon={PlayIcon} className="size-3 fill-current" />
        {t.tasks.start}
      </Button>
      <Button
        ref={queueButton}
        size="lg"
        className="min-w-0 flex-1 rounded-xl px-2"
        disabled={disabled}
        aria-keyshortcuts={MODIFIER_KEYS.submitAriaShortcut}
        onClick={onQueue}
        data-testid="new-task-queue"
      >
        {/* Keys that do not fit beside the text wrap to a line under it, out of sight. */}
        <span className="flex h-5 min-w-0 flex-wrap justify-center gap-x-1.5 overflow-hidden">
          <span className="h-5 max-w-full truncate">{t.tasks.addToQueue}</span>
          <SubmitKeys className="h-5 *:bg-primary-foreground/15 *:text-primary-foreground/70" />
        </span>
      </Button>
    </div>
  )
}

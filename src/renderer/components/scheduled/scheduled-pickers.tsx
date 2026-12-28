import {
  ArrowDown01Icon,
  BotIcon,
  FolderOpenIcon,
  FolderXIcon,
  Tick02Icon,
  WorkflowCircle05Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useMemo, type ReactNode, type RefObject } from 'react'
import { agentTitleText, type AgentTitleParts } from '../../../shared/agent-models'
import { chatAgent, usableChatAgents } from '../../../shared/chats'
import { agentName, type Agent } from '../../../shared/providers'
import type { RemoteAgent, RemoteComputer } from '../../../shared/remote'
import {
  SCHEDULED_TASK_TARGETS,
  type ScheduledTask,
  type ScheduledTaskTarget,
} from '../../../shared/scheduled-tasks'
import { useAgentTitle } from '../../lib/agent-title'
import { computerOfId, projectLabel, type IssueProject } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import type { ProjectChoice } from '../../lib/project-choices'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { resolveRemoteTaskAgent, resolveTaskAgent } from '../../store/scheduled-store'
import { AgentTitleColumns, AgentTitleInline } from '../agent-title'
import { Icon } from '../icon'
import { ProjectPicker } from '../issues/property-picker'
import { useComputers, useIssueProjects } from '../issues/use-issue-projects'
import { ProjectGlyph } from '../project-glyph'
import { AgentIcon, MarkedAgentIcon } from '../provider-icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

/** The look of the buttons under the instructions in a task's form, on a small ghost `Button`. */
const PICKER = 'min-w-0 shrink gap-1.5 px-2 font-normal'
/** The icons of those buttons that are no agent's, whose marks would be as large. */
const PICKER_ICON = 'size-3.5 shrink-0 text-muted-foreground'

/**
 * The other computer a scheduled task is of, by its id in the window (see
 * `remoteId`); `null` for this computer's, and for one of a computer no
 * longer added.
 */
export function useTaskComputer(taskId: number | null): RemoteComputer | null {
  const computers = useComputers()
  return taskId === null ? null : (computerOfId(computers, taskId) ?? null)
}

/** An agent that a scheduled task can run with, this computer's or another's. */
interface TaskAgent {
  id: string
  /** What shows in place of its title while its model is not known. */
  name: string
  title: AgentTitleParts
  icon(className: string): ReactNode
}

/** The agent a scheduled task runs with: the one it names, or the default one. */
interface ResolvedAgent {
  /** `null` for one that is gone, and for a default one that there is not, or that is not known yet. */
  agent: TaskAgent | null
  label: string
  isDefault: boolean
  unavailable: boolean
}

const remoteTaskAgent = (agent: RemoteAgent): TaskAgent => ({
  id: agent.id,
  name: agent.name,
  title: { model: agent.model, effort: agent.effort },
  icon: (className) => (
    <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className={className} />
  ),
})

/** The agents a scheduled task can run with on `computer`, this one for `null`. */
function useTaskAgents(computer: RemoteComputer | null): {
  usable: TaskAgent[]
  resolve(agentId: string | null): ResolvedAgent
} {
  const tools = useAppStore((state) => state.tools)
  const providers = useAppStore((state) => state.providers)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const titleOf = useAgentTitle()
  return useMemo(() => {
    if (computer !== null) {
      return {
        usable: (computer.agents ?? []).map(remoteTaskAgent),
        resolve(agentId) {
          const resolved = resolveRemoteTaskAgent(agentId, computer.agents)
          return { ...resolved, agent: resolved.agent && remoteTaskAgent(resolved.agent) }
        },
      }
    }
    const usable = usableChatAgents(tools, providers, launchSettings)
    const standard = chatAgent(tools, providers, launchSettings)
    const shown = (agent: Agent): TaskAgent => ({
      id: agent.id,
      name: providers === null ? '' : agentName(agent, providers),
      title: titleOf(agent),
      icon: (className) => (
        <AgentIcon toolId={agent.harness} providerId={agent.providerId} className={className} />
      ),
    })
    return {
      usable: usable.map(shown),
      resolve(agentId) {
        const resolved = resolveTaskAgent(agentId, providers, usable, standard)
        return { ...resolved, agent: resolved.agent && shown(resolved.agent) }
      },
    }
  }, [computer, tools, providers, launchSettings, titleOf])
}

/** The icon and the title of the agent a task runs with, and with `marked`, that it is the default one. */
function AgentLabel({
  resolved: { agent, label, isDefault },
  marked = false,
}: {
  resolved: ResolvedAgent
  marked?: boolean
}) {
  const t = useMessages()
  const asDefault = marked && isDefault
  return (
    <>
      {agent === null ? (
        <Icon icon={BotIcon} className="size-3.5 shrink-0" />
      ) : (
        agent.icon('size-3.5 shrink-0')
      )}
      {asDefault && <span className="shrink-0">{t.scheduled.default}</span>}
      {agent !== null ? (
        <AgentTitleInline
          {...agent.title}
          fallback={label}
          className={cn(asDefault && 'text-muted-foreground')}
        />
      ) : (
        !asDefault && <span className="truncate">{label}</span>
      )}
    </>
  )
}

/** The agent of a scheduled task, among those of its computer (see `AgentLabel`). */
export function TaskAgentTag({
  taskId,
  agentId,
  marked,
  className,
}: {
  taskId: number
  agentId: string | null
  marked?: boolean
  className?: string
}) {
  const resolved = useTaskAgents(useTaskComputer(taskId)).resolve(agentId)
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5',
        resolved.unavailable && 'opacity-60',
        className,
      )}
    >
      <AgentLabel resolved={resolved} marked={marked} />
    </span>
  )
}

/**
 * Picks the agent a task runs with, of those of `computer`, this one for
 * `null`, each by the model it runs and its effort level; or the default
 * one, whichever that is as the task runs.
 */
export function TaskAgentPicker({
  computer,
  value,
  onChange,
  className,
}: {
  computer: RemoteComputer | null
  value: string | null
  onChange(agentId: string | null): void
  className?: string
}) {
  const t = useMessages()
  const showSettings = useAppStore((state) => state.showSettings)
  const { usable, resolve } = useTaskAgents(computer)
  const picked = resolve(value)
  const standard = resolve(null).agent
  const check = <Icon icon={Tick02Icon} className="ml-auto size-3.5 text-foreground" />
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn(PICKER, 'max-w-72', className)}
            aria-label={t.common.agentIs(
              picked.isDefault || picked.agent === null
                ? picked.label
                : agentTitleText(picked.agent.title, picked.label),
            )}
            data-testid="scheduled-task-agent-picker"
          />
        }
      >
        <AgentLabel resolved={picked} marked />
        <Icon icon={ArrowDown01Icon} className={PICKER_ICON} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <DropdownMenuItem onClick={() => onChange(null)} data-testid="scheduled-task-agent-default">
          {standard === null ? <Icon icon={BotIcon} /> : standard.icon('size-4 shrink-0')}
          <span className="shrink-0">{t.scheduled.default}</span>
          {standard !== null && (
            <AgentTitleInline
              {...standard.title}
              fallback={standard.name}
              className="text-xs text-muted-foreground"
            />
          )}
          {value === null && check}
        </DropdownMenuItem>
        {usable.map((agent) => (
          <DropdownMenuItem
            key={agent.id}
            onClick={() => onChange(agent.id)}
            data-testid={`scheduled-task-agent-option-${agent.id}`}
          >
            {agent.icon('size-4 shrink-0')}
            <AgentTitleColumns {...agent.title} fallback={agent.name} />
            {value === agent.id && check}
          </DropdownMenuItem>
        ))}
        {usable.length === 0 && computer === null && (
          <DropdownMenuItem onClick={() => showSettings('agents')}>
            {t.common.setUpAgent}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * What a task's project is called (see `projectLabel`), or that it has none,
 * on `computer`: this computer for `null`.
 */
function useProjectName(
  project: IssueProject | undefined,
  computer: RemoteComputer | null,
): string {
  const t = useMessages()
  if (project !== undefined) return projectLabel(project)
  return computer === null ? t.common.noProject : t.scheduled.noProjectOn(computer.name)
}

/** The project a scheduled task runs in, `undefined` for none, and what it is called. */
export function useTaskProject(task: Pick<ScheduledTask, 'id' | 'projectId'>): {
  project: IssueProject | undefined
  name: string
} {
  const project = useIssueProjects().find(({ id }) => id === task.projectId)
  return { project, name: useProjectName(project, useTaskComputer(task.id)) }
}

/**
 * Picks the project a task runs in, of `projects`; another computer's are
 * named with the computer's name before them. Until one is picked, it says
 * that the task has none, on `computer`: this computer for `null`.
 */
export function TaskProjectPicker({
  value,
  onChange,
  projects,
  computer,
  invalid,
  triggerRef,
}: {
  value: ProjectChoice
  onChange(projectId: ProjectChoice): void
  projects: readonly IssueProject[]
  computer: RemoteComputer | null
  /** Whether it is why the task could not be saved. */
  invalid: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const t = useMessages()
  const project = value === null ? undefined : projects.find(({ id }) => id === value)
  const label = useProjectName(project, computer)
  return (
    <ProjectPicker
      projects={projects}
      withNone={false}
      value={project ? project.id : null}
      onChange={onChange}
      finalFocus={focusAfterOverlay}
      triggerProps={{
        ref: triggerRef,
        render: (
          <Button
            variant="ghost"
            size="sm"
            // Its chevron, which `ComboboxTrigger` puts last, as small as the others.
            className={cn(PICKER, 'max-w-48 [&>svg:last-child]:size-3.5')}
            aria-label={t.common.projectIs(label)}
            aria-invalid={invalid || undefined}
            data-testid="scheduled-task-project-picker"
          />
        ),
      }}
    >
      {project ? (
        <ProjectGlyph icon={project.icon} className={PICKER_ICON} />
      ) : (
        <Icon icon={FolderXIcon} className={PICKER_ICON} />
      )}
      <span
        className="min-w-0 truncate"
        data-user-text={project || computer !== null ? '' : undefined}
      >
        {label}
      </span>
    </ProjectPicker>
  )
}

/** The icon of each place a task's sessions start in. */
export const PLACE_ICONS: Record<ScheduledTaskTarget, IconSvgElement> = {
  local: FolderOpenIcon,
  worktree: WorkflowCircle05Icon,
}

/** Picks where a task's sessions start: in the project's own folder, or each in a worktree of its own. */
export function TaskPlacePicker({
  value,
  onChange,
}: {
  value: ScheduledTaskTarget
  onChange(target: ScheduledTaskTarget): void
}) {
  const t = useMessages()
  const options = SCHEDULED_TASK_TARGETS.map((target) => ({
    value: target,
    label: t.scheduled[target],
  }))
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(picked) => {
        if (picked !== null) onChange(picked)
      }}
    >
      <SelectTrigger
        size="sm"
        className={cn(
          PICKER,
          // As the ghost buttons beside it.
          'border-transparent text-[0.8rem] hover:bg-muted hover:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground dark:bg-transparent dark:hover:bg-muted/50 [&>span:last-child>svg]:size-3.5',
        )}
        aria-label={t.scheduled.folder}
        data-testid="scheduled-task-place"
      >
        <Icon icon={PLACE_ICONS[value]} className={PICKER_ICON} />
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            data-testid={`scheduled-task-place-${option.value}`}
          >
            <span className="flex items-center gap-2">
              <Icon icon={PLACE_ICONS[option.value]} className="size-4 text-muted-foreground" />
              {option.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

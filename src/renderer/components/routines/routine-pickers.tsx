import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  FolderOpenIcon,
  FolderXIcon,
  GitBranchIcon,
  PlayIcon,
  SparklesIcon,
} from 'lucide-react'
import { useMemo, type ComponentProps } from 'react'
import { agentTitleText } from '../../../shared/agent-models'
import { chatAgent, usableChatAgents } from '../../../shared/chats'
import { agentName, type Agent } from '../../../shared/providers'
import type { RemoteComputer } from '../../../shared/remote'
import type { Routine, RoutineTarget } from '../../../shared/routines'
import { useAgentTitle } from '../../lib/agent-title'
import { computerOfId, projectLabel, type IssueProject } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import type { ProjectChoice } from '../../lib/project-choices'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import {
  resolveRemoteRoutineAgent,
  resolveRoutineAgent,
  useRoutinesStore,
} from '../../store/routines-store'
import { ProjectPicker } from '../issues/property-picker'
import { useComputers, useIssueProjects } from '../issues/use-issue-projects'
import { AgentTitleColumns, AgentTitleInline } from '../agent-title'
import { ProjectGlyph } from '../project-glyph'
import { AgentIcon, MarkedAgentIcon } from '../provider-icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Spinner } from '../ui/spinner'

/** Shared hook returning Hoot's current usable agents and resolved default agent. */
export function useUsableAgents() {
  const tools = useAppStore((state) => state.tools)
  const providers = useAppStore((state) => state.providers)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const usable = useMemo(
    () => usableChatAgents(tools, providers, launchSettings),
    [tools, providers, launchSettings],
  )
  const defaultAgent = useMemo(
    () => chatAgent(tools, providers, launchSettings),
    [tools, providers, launchSettings],
  )
  return { providers, usable, defaultAgent }
}

/**
 * The other computer a routine is of, by its id in the window (see
 * `remoteId`); `null` for this computer's, and for one of a computer no
 * longer added.
 */
export function useRoutineComputer(routineId: number | null): RemoteComputer | null {
  const computers = useComputers()
  return routineId === null ? null : (computerOfId(computers, routineId) ?? null)
}

/** Compact inline visual tag for a routine's agent (icon + name), among its computer's agents. */
export function RoutineAgentTag({
  routineId,
  agentId,
  className,
}: {
  routineId: number
  agentId: string | null
  className?: string
}) {
  const computer = useRoutineComputer(routineId)
  return computer === null ? (
    <LocalRoutineAgentTag agentId={agentId} className={className} />
  ) : (
    <RemoteRoutineAgentTag agentId={agentId} computer={computer} className={className} />
  )
}

/** The tag of another computer's routine's agent, among that computer's agents. */
function RemoteRoutineAgentTag({
  agentId,
  computer,
  className,
}: {
  agentId: string | null
  computer: RemoteComputer
  className?: string
}) {
  const t = useMessages()
  const resolved = resolveRemoteRoutineAgent(agentId, computer.agents)
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
        resolved.unavailable && 'opacity-60',
        className,
      )}
    >
      {resolved.agent ? (
        <MarkedAgentIcon
          harness={resolved.agent.harness}
          mark={resolved.agent.mark}
          className="size-3.5 shrink-0"
        />
      ) : (
        <BotIcon className="size-3.5 shrink-0" />
      )}
      {resolved.isDefault ? (
        <span className="truncate">{t.routines.default}</span>
      ) : resolved.agent ? (
        <AgentTitleInline
          model={resolved.agent.model}
          effort={resolved.agent.effort}
          fallback={resolved.label}
        />
      ) : (
        <span className="truncate">{resolved.label}</span>
      )}
    </span>
  )
}

function LocalRoutineAgentTag({
  agentId,
  className,
}: {
  agentId: string | null
  className?: string
}) {
  const t = useMessages()
  const { providers, usable, defaultAgent } = useUsableAgents()
  const titleOf = useAgentTitle()
  const resolved = resolveRoutineAgent(agentId, providers, usable, defaultAgent)
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
        resolved.unavailable && 'opacity-60',
        className,
      )}
    >
      {resolved.agent ? (
        <AgentIcon
          toolId={resolved.agent.harness}
          providerId={resolved.agent.providerId}
          className="size-3.5 shrink-0"
        />
      ) : (
        <BotIcon className="size-3.5 shrink-0" />
      )}
      {resolved.isDefault ? (
        <span className="truncate">{t.routines.default}</span>
      ) : resolved.agent ? (
        <AgentTitleInline {...titleOf(resolved.agent)} fallback={resolved.label} />
      ) : (
        <span className="truncate">{resolved.label}</span>
      )}
    </span>
  )
}

/**
 * Compact inline visual tag for a routine's project, or that it has none, with
 * the computer's name before it for another computer's routine.
 */
export function RoutineProjectTag({
  routineId,
  projectId,
  target,
  className,
}: {
  routineId: number
  projectId: number | null
  target: RoutineTarget
  className?: string
}) {
  const t = useMessages()
  const projects = useIssueProjects()
  const computer = useRoutineComputer(routineId)
  const project =
    projectId === null ? undefined : projects.find((candidate) => candidate.id === projectId)
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
        className,
      )}
    >
      {project ? (
        <>
          <ProjectGlyph icon={project.icon} className="size-3.5" />
          <span className="truncate" data-user-text="">
            {projectLabel(project)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground/75">
            <span>·</span>
            {target === 'worktree' ? t.routines.worktree : t.routines.local}
          </span>
        </>
      ) : (
        <>
          <FolderXIcon className="size-3.5 shrink-0" />
          <span className="truncate" data-user-text={computer === null ? undefined : ''}>
            {computer === null ? t.common.noProject : t.routines.noProjectOn(computer.name)}
          </span>
        </>
      )}
    </span>
  )
}

/**
 * Project picker reusing Hoot's Combobox `ProjectPicker`, offering
 * `projects`; another computer's are named with the computer's name before
 * them. Until one is picked, it says that the routine has none, on
 * `computer`: this computer for `null`.
 */
export function RoutineProjectPicker({
  value,
  onChange,
  projects,
  computer,
  className,
}: {
  value: ProjectChoice
  onChange(projectId: ProjectChoice): void
  projects: readonly IssueProject[]
  computer: RemoteComputer | null
  className?: string
}) {
  const t = useMessages()
  const project = value === null ? undefined : projects.find(({ id }) => id === value)
  const label = project
    ? projectLabel(project)
    : computer === null
      ? t.common.noProject
      : t.routines.noProjectOn(computer.name)

  return (
    <ProjectPicker
      projects={projects}
      withNone={false}
      value={project ? project.id : null}
      onChange={onChange}
      triggerProps={{
        render: (
          <Button
            variant="secondary"
            size="xs"
            className={cn('max-w-56 gap-1.5 rounded-md px-2 font-normal', className)}
            aria-label={t.common.projectIs(label)}
            data-testid="routine-project-picker"
          />
        ),
      }}
    >
      {project ? (
        <ProjectGlyph icon={project.icon} className="size-3.5 text-muted-foreground" />
      ) : (
        <FolderXIcon className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span
        className={cn('min-w-0 truncate', !project && 'text-muted-foreground')}
        data-user-text={project || computer !== null ? '' : undefined}
      >
        {label}
      </span>
    </ProjectPicker>
  )
}

/**
 * Agent picker listing the default agent plus every usable agent, each
 * titled with the model it runs and its effort level: this computer's,
 * matching Hoot's `ChatAgentMenuEntries`, or for `computer`, that computer's,
 * as its menus list them.
 */
export function RoutineAgentPicker({
  computer,
  ...props
}: {
  computer: RemoteComputer | null
  value: string | null
  onChange(agentId: string | null): void
  align?: 'start' | 'end'
  className?: string
}) {
  return computer === null ? (
    <LocalRoutineAgentPicker {...props} />
  ) : (
    <RemoteRoutineAgentPicker computer={computer} {...props} />
  )
}

/** The agent picker of another computer's routine: that computer's agents, as its menus list them. */
function RemoteRoutineAgentPicker({
  computer,
  value,
  onChange,
  align = 'start',
  className,
}: {
  computer: RemoteComputer
  value: string | null
  onChange(agentId: string | null): void
  align?: 'start' | 'end'
  className?: string
}) {
  const t = useMessages()
  const agents = computer.agents ?? []
  const resolved = resolveRemoteRoutineAgent(value, computer.agents)
  const defaultAgent = resolveRemoteRoutineAgent(null, computer.agents).agent
  const selectedTitle =
    resolved.agent === null ? null : { model: resolved.agent.model, effort: resolved.agent.effort }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={cn(
              'h-7 max-w-72 min-w-0 shrink gap-1.5 rounded-full px-2.5 font-normal',
              className,
            )}
            aria-label={t.common.agentIs(
              resolved.isDefault
                ? t.routines.default
                : agentTitleText(selectedTitle ?? { model: null, effort: null }, resolved.label),
            )}
            data-testid="routine-agent-picker"
          />
        }
      >
        {resolved.agent ? (
          <MarkedAgentIcon
            harness={resolved.agent.harness}
            mark={resolved.agent.mark}
            className="size-3.5 shrink-0"
          />
        ) : (
          <SparklesIcon className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        {resolved.isDefault ? (
          <span className="min-w-0 truncate text-muted-foreground">{t.routines.defaultAgent}</span>
        ) : selectedTitle !== null ? (
          <AgentTitleInline {...selectedTitle} fallback={resolved.label} />
        ) : (
          <span className="min-w-0 truncate">{resolved.label}</span>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <DropdownMenuItem onClick={() => onChange(null)} data-testid="routine-agent-default">
          {defaultAgent ? (
            <MarkedAgentIcon
              harness={defaultAgent.harness}
              mark={defaultAgent.mark}
              className="size-4 shrink-0"
            />
          ) : (
            <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{t.routines.default}</span>
          {defaultAgent && (
            <span className="ml-1 min-w-0 truncate text-xs text-muted-foreground">
              <AgentTitleInline
                model={defaultAgent.model}
                effort={defaultAgent.effort}
                fallback={defaultAgent.name}
              />
            </span>
          )}
          {value === null && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
        </DropdownMenuItem>
        {agents.map((agent) => (
          <DropdownMenuItem
            key={agent.id}
            onClick={() => onChange(agent.id)}
            data-testid={`routine-agent-option-${agent.id}`}
          >
            <MarkedAgentIcon
              harness={agent.harness}
              mark={agent.mark}
              className="size-4 shrink-0"
            />
            <AgentTitleColumns model={agent.model} effort={agent.effort} fallback={agent.name} />
            {value === agent.id && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function LocalRoutineAgentPicker({
  value,
  onChange,
  align = 'start',
  className,
}: {
  value: string | null
  onChange(agentId: string | null): void
  align?: 'start' | 'end'
  className?: string
}) {
  const t = useMessages()
  const { providers, usable, defaultAgent } = useUsableAgents()
  const showSettings = useAppStore((state) => state.showSettings)
  const titleOf = useAgentTitle()
  const resolved = resolveRoutineAgent(value, providers, usable, defaultAgent)
  const selectedTitle = resolved.agent === null ? null : titleOf(resolved.agent)
  const defaultTitle = defaultAgent === null ? null : titleOf(defaultAgent)
  const nameOf = (agent: Agent) => (providers === null ? '' : agentName(agent, providers))

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={cn(
              'h-7 max-w-72 min-w-0 shrink gap-1.5 rounded-full px-2.5 font-normal',
              className,
            )}
            aria-label={t.common.agentIs(
              resolved.isDefault
                ? t.routines.default
                : agentTitleText(selectedTitle ?? { model: null, effort: null }, resolved.label),
            )}
            data-testid="routine-agent-picker"
          />
        }
      >
        {resolved.agent ? (
          <AgentIcon
            toolId={resolved.agent.harness}
            providerId={resolved.agent.providerId}
            className="size-3.5 shrink-0"
          />
        ) : (
          <SparklesIcon className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        {resolved.isDefault ? (
          <span className="min-w-0 truncate text-muted-foreground">{t.routines.defaultAgent}</span>
        ) : selectedTitle !== null ? (
          <AgentTitleInline {...selectedTitle} fallback={resolved.label} />
        ) : (
          <span className="min-w-0 truncate">{resolved.label}</span>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <DropdownMenuItem onClick={() => onChange(null)} data-testid="routine-agent-default">
          {defaultAgent ? (
            <AgentIcon
              toolId={defaultAgent.harness}
              providerId={defaultAgent.providerId}
              className="size-4 shrink-0"
            />
          ) : (
            <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{t.routines.default}</span>
          {defaultAgent && defaultTitle && (
            <span className="ml-1 min-w-0 truncate text-xs text-muted-foreground">
              <AgentTitleInline {...defaultTitle} fallback={nameOf(defaultAgent)} />
            </span>
          )}
          {value === null && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
        </DropdownMenuItem>
        {usable.length > 0 ? (
          usable.map((agent) => (
            <DropdownMenuItem
              key={agent.id}
              onClick={() => onChange(agent.id)}
              data-testid={`routine-agent-option-${agent.id}`}
            >
              <AgentIcon
                toolId={agent.harness}
                providerId={agent.providerId}
                className="size-4 shrink-0"
              />
              <AgentTitleColumns {...titleOf(agent)} fallback={nameOf(agent)} />
              {value === agent.id && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
            </DropdownMenuItem>
          ))
        ) : (
          <DropdownMenuItem onClick={() => showSettings('agents')}>
            {t.common.setUpAgent}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function targetItemClass(active: boolean): string {
  return cn(
    'inline-flex h-full items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active
      ? 'bg-background text-foreground shadow-xs'
      : 'text-muted-foreground hover:text-foreground',
  )
}

/** Compact 2-state toggle between running in a project's Local folder or a fresh Worktree. */
export function RoutineTargetToggle({
  value,
  onChange,
  className,
}: {
  value: RoutineTarget
  onChange(target: RoutineTarget): void
  className?: string
}) {
  const t = useMessages()
  return (
    <div
      role="radiogroup"
      aria-label={t.routines.folder}
      className={cn('inline-flex h-7 shrink-0 items-center rounded-lg bg-muted p-0.5', className)}
      data-testid="routine-target-toggle"
    >
      <button
        type="button"
        role="radio"
        aria-checked={value === 'local'}
        onClick={() => onChange('local')}
        className={targetItemClass(value === 'local')}
      >
        <FolderOpenIcon className="size-3.5" />
        {t.routines.local}
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'worktree'}
        onClick={() => onChange('worktree')}
        className={targetItemClass(value === 'worktree')}
      >
        <GitBranchIcon className="size-3.5" />
        {t.routines.worktree}
      </button>
    </div>
  )
}

/** Primary one-click run trigger on a routine card. */
export function RoutineRunButton({ routine, className }: { routine: Routine; className?: string }) {
  const t = useMessages()
  const running = useRoutinesStore((state) => state.runningIds.includes(routine.id))
  const runRoutine = useRoutinesStore((state) => state.runRoutine)

  return (
    <Button
      variant="outline"
      size="xs"
      className={cn('shrink-0', className)}
      disabled={running}
      onClick={(event) => {
        event.stopPropagation()
        void runRoutine(routine.id)
      }}
      data-testid={`routine-run-${routine.id}`}
    >
      {running ? <Spinner /> : <PlayIcon className="fill-current" />}
      {t.routines.run}
    </Button>
  )
}

/** Compact single-select Agent filter for the Routines toolbar. */
export function RoutineAgentFilter({
  value,
  onChange,
  variant = 'ghost',
  size = 'sm',
  align = 'end',
  showLeadingIcon = false,
  className,
  testId = 'routines-agent-filter',
}: {
  value: string | 'default' | null
  onChange(next: string | 'default' | null): void
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
  align?: 'start' | 'end'
  showLeadingIcon?: boolean
  className?: string
  testId?: string
}) {
  const t = useMessages()
  const { providers, usable } = useUsableAgents()
  const titleOf = useAgentTitle()
  const activeAgent =
    value !== null && value !== 'default'
      ? usable.find((candidate) => candidate.id === value)
      : undefined
  const label = value === 'default' ? t.routines.defaultAgent : t.routines.allAgents

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={variant}
            size={size}
            className={cn(
              'shrink-0 font-normal',
              value === null ? 'text-muted-foreground' : 'text-foreground',
              className,
            )}
            data-testid={testId}
          />
        }
      >
        {activeAgent && providers ? (
          <>
            <AgentIcon
              toolId={activeAgent.harness}
              providerId={activeAgent.providerId}
              className="size-3.5 shrink-0"
            />
            <AgentTitleInline
              {...titleOf(activeAgent)}
              fallback={agentName(activeAgent, providers)}
              className="max-w-72"
            />
          </>
        ) : (
          <>
            {value === 'default' ? (
              <SparklesIcon className="size-3.5 shrink-0 text-muted-foreground" />
            ) : showLeadingIcon ? (
              <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
            ) : null}
            <span className="max-w-36 truncate">{label}</span>
          </>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-auto min-w-48 [app-region:no-drag]">
        <DropdownMenuItem onClick={() => onChange(null)}>
          <span>{t.routines.allAgents}</span>
          {value === null && <CheckIcon className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('default')}>
          <SparklesIcon className="size-4 text-muted-foreground" />
          <span>{t.routines.defaultAgent}</span>
          {value === 'default' && <CheckIcon className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        {usable.map((agent) => (
          <DropdownMenuItem key={agent.id} onClick={() => onChange(agent.id)}>
            <AgentIcon
              toolId={agent.harness}
              providerId={agent.providerId}
              className="size-4 shrink-0"
            />
            <AgentTitleColumns
              {...titleOf(agent)}
              fallback={providers ? agentName(agent, providers) : ''}
            />
            {value === agent.id && <CheckIcon className="ml-auto size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

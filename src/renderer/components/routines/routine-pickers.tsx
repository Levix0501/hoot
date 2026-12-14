import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  GlobeIcon,
  PlayIcon,
  SparklesIcon,
} from 'lucide-react'
import { Fragment, useMemo, type ComponentProps } from 'react'
import { chatAgent, usableChatAgents } from '../../../shared/chats'
import { agentName } from '../../../shared/providers'
import type { RemoteComputer } from '../../../shared/remote'
import type { Routine, RoutineTarget } from '../../../shared/routines'
import { computerOfId, projectLabel, type IssueProject } from '../../lib/issue-projects'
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
import { AgentIcon, MarkedAgentIcon } from '../provider-icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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
      <span className="truncate">{resolved.isDefault ? 'Default' : resolved.label}</span>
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
  const { providers, usable, defaultAgent } = useUsableAgents()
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
      <span className="truncate">{resolved.isDefault ? 'Default' : resolved.label}</span>
    </span>
  )
}

/**
 * Compact inline visual tag for a routine's project (or Global when unset),
 * with the computer's name before it for another computer's routine.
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
          <FolderIcon className="size-3.5 shrink-0" />
          <span className="truncate" data-user-text="">
            {projectLabel(project)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground/75">
            <span>·</span>
            {target === 'worktree' ? 'Worktree' : 'Local'}
          </span>
        </>
      ) : (
        <>
          <GlobeIcon className="size-3.5 shrink-0" />
          <span className="truncate" data-user-text={computer === null ? undefined : ''}>
            {computer === null ? 'Global' : `${computer.name} · Global`}
          </span>
        </>
      )}
    </span>
  )
}

/**
 * Project picker reusing Hoot's Combobox `ProjectPicker`, offering
 * `projects`; another computer's are named with the computer's name before
 * them. No project is `computer`'s: this computer's for `null`.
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
  const project = value === null ? undefined : projects.find(({ id }) => id === value)
  const label = project
    ? projectLabel(project)
    : computer === null
      ? 'No project'
      : `${computer.name} · No project`

  return (
    <ProjectPicker
      projects={projects}
      value={project ? project.id : null}
      onChange={onChange}
      triggerProps={{
        render: (
          <Button
            variant="secondary"
            size="xs"
            className={cn('max-w-56 gap-1.5 rounded-md px-2 font-normal', className)}
            aria-label={`Project: ${label}`}
            data-testid="routine-project-picker"
          />
        ),
      }}
    >
      {project ? (
        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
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
 * Agent picker listing the default agent plus every usable agent grouped by
 * harness: this computer's, matching Hoot's `ChatAgentMenuEntries`, or for
 * `computer`, that computer's, as its menus list them.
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
  const agents = computer.agents ?? []
  const resolved = resolveRemoteRoutineAgent(value, computer.agents)
  const defaultAgent = resolveRemoteRoutineAgent(null, computer.agents).agent

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={cn('h-7 max-w-52 gap-1.5 rounded-full px-2.5 font-normal', className)}
            aria-label={`Agent: ${resolved.isDefault ? 'Default' : resolved.label}`}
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
        <span className={cn('min-w-0 truncate', resolved.isDefault && 'text-muted-foreground')}>
          {resolved.isDefault ? 'Default agent' : resolved.label}
        </span>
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
          <span className="truncate">Default</span>
          {defaultAgent && (
            <span className="ml-1 truncate text-xs text-muted-foreground">{defaultAgent.name}</span>
          )}
          {value === null && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
        </DropdownMenuItem>
        {agents.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {agents.map((agent, index) => (
              <Fragment key={agent.id}>
                {index > 0 && agents[index - 1]?.harness !== agent.harness && (
                  <DropdownMenuSeparator />
                )}
                <DropdownMenuItem
                  onClick={() => onChange(agent.id)}
                  data-testid={`routine-agent-option-${agent.id}`}
                >
                  <MarkedAgentIcon
                    harness={agent.harness}
                    mark={agent.mark}
                    className="size-4 shrink-0"
                  />
                  <span className="truncate">{agent.name}</span>
                  {value === agent.id && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </>
        )}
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
  const { providers, usable, defaultAgent } = useUsableAgents()
  const showSettings = useAppStore((state) => state.showSettings)
  const resolved = resolveRoutineAgent(value, providers, usable, defaultAgent)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={cn('h-7 max-w-52 gap-1.5 rounded-full px-2.5 font-normal', className)}
            aria-label={`Agent: ${resolved.isDefault ? 'Default' : resolved.label}`}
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
        <span className={cn('min-w-0 truncate', resolved.isDefault && 'text-muted-foreground')}>
          {resolved.isDefault ? 'Default agent' : resolved.label}
        </span>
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
          <span className="truncate">Default</span>
          {defaultAgent && providers && (
            <span className="ml-1 truncate text-xs text-muted-foreground">
              {agentName(defaultAgent, providers)}
            </span>
          )}
          {value === null && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
        </DropdownMenuItem>
        {usable.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            {usable.map((agent, index) => (
              <Fragment key={agent.id}>
                {index > 0 && usable[index - 1]?.harness !== agent.harness && (
                  <DropdownMenuSeparator />
                )}
                <DropdownMenuItem
                  onClick={() => onChange(agent.id)}
                  data-testid={`routine-agent-option-${agent.id}`}
                >
                  <AgentIcon
                    toolId={agent.harness}
                    providerId={agent.providerId}
                    className="size-4 shrink-0"
                  />
                  <span className="truncate">{providers ? agentName(agent, providers) : ''}</span>
                  {value === agent.id && <CheckIcon className="ml-auto size-3.5 text-foreground" />}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </>
        ) : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => showSettings('agents')}>
              Set up an Agent…
            </DropdownMenuItem>
          </>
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
  return (
    <div
      role="radiogroup"
      aria-label="Session folder"
      className={cn('inline-flex h-7 items-center rounded-lg bg-muted p-0.5', className)}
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
        Local
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'worktree'}
        onClick={() => onChange('worktree')}
        className={targetItemClass(value === 'worktree')}
      >
        <GitBranchIcon className="size-3.5" />
        Worktree
      </button>
    </div>
  )
}

/** Primary one-click run trigger on a routine card. */
export function RoutineRunButton({ routine, className }: { routine: Routine; className?: string }) {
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
      Run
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
  const { providers, usable } = useUsableAgents()
  const activeAgent =
    value !== null && value !== 'default'
      ? usable.find((candidate) => candidate.id === value)
      : undefined
  const label =
    value === null
      ? 'All agents'
      : value === 'default'
        ? 'Default agent'
        : activeAgent && providers
          ? agentName(activeAgent, providers)
          : 'All agents'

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
        {activeAgent ? (
          <AgentIcon
            toolId={activeAgent.harness}
            providerId={activeAgent.providerId}
            className="size-3.5 shrink-0"
          />
        ) : value === 'default' ? (
          <SparklesIcon className="size-3.5 shrink-0 text-muted-foreground" />
        ) : showLeadingIcon ? (
          <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
        ) : null}
        <span className="max-w-36 truncate">{label}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-auto min-w-48 [app-region:no-drag]">
        <DropdownMenuItem onClick={() => onChange(null)}>
          <span>All agents</span>
          {value === null && <CheckIcon className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('default')}>
          <SparklesIcon className="size-4 text-muted-foreground" />
          <span>Default agent</span>
          {value === 'default' && <CheckIcon className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        {usable.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {usable.map((agent, index) => (
              <Fragment key={agent.id}>
                {index > 0 && usable[index - 1]?.harness !== agent.harness && (
                  <DropdownMenuSeparator />
                )}
                <DropdownMenuItem onClick={() => onChange(agent.id)}>
                  <AgentIcon
                    toolId={agent.harness}
                    providerId={agent.providerId}
                    className="size-4 shrink-0"
                  />
                  <span className="truncate">{providers ? agentName(agent, providers) : ''}</span>
                  {value === agent.id && <CheckIcon className="ml-auto size-3.5" />}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

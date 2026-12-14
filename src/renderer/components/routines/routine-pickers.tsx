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
import type { Routine, RoutineTarget } from '../../../shared/routines'
import { issueProjects } from '../../lib/issue-projects'
import type { ProjectChoice } from '../../lib/project-choices'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { resolveRoutineAgent, useRoutinesStore } from '../../store/routines-store'
import { ProjectPicker } from '../issues/property-picker'
import { AgentIcon } from '../provider-icon'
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

/** Compact inline visual tag for a routine's agent (icon + name). */
export function RoutineAgentTag({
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

/** Compact inline visual tag for a routine's project (or Global when unset). */
export function RoutineProjectTag({
  projectId,
  target,
  className,
}: {
  projectId: number | null
  target: RoutineTarget
  className?: string
}) {
  const project = useAppStore((state) =>
    projectId === null ? undefined : state.projects.find((candidate) => candidate.id === projectId),
  )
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
          <span className="truncate">{project.name}</span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground/75">
            <span>·</span>
            {target === 'worktree' ? 'Worktree' : 'Local'}
          </span>
        </>
      ) : (
        <>
          <GlobeIcon className="size-3.5 shrink-0" />
          <span className="truncate">Global</span>
        </>
      )}
    </span>
  )
}

/** Project picker reusing Hoot's Combobox `ProjectPicker`. */
export function RoutineProjectPicker({
  value,
  onChange,
  className,
}: {
  value: ProjectChoice
  onChange(projectId: ProjectChoice): void
  className?: string
}) {
  const projects = useAppStore((state) => state.projects)
  const project = value === null ? undefined : projects.find(({ id }) => id === value)
  // This computer's projects alone: a routine runs here.
  const choices = useMemo(() => issueProjects(projects, []), [projects])

  return (
    <ProjectPicker
      projects={choices}
      value={project ? project.id : null}
      onChange={onChange}
      triggerProps={{
        render: (
          <Button
            variant="secondary"
            size="xs"
            className={cn('max-w-56 gap-1.5 rounded-md px-2 font-normal', className)}
            aria-label={`Project: ${project?.name ?? 'No project'}`}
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
      <span className={cn('min-w-0 truncate', !project && 'text-muted-foreground')}>
        {project ? project.name : 'No project'}
      </span>
    </ProjectPicker>
  )
}

/**
 * Agent picker listing Hoot's default agent plus every usable agent grouped by
 * harness, matching Hoot's `ChatAgentMenuEntries`.
 */
export function RoutineAgentPicker({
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

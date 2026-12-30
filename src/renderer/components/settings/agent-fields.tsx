import { AlertCircleIcon, Cancel01Icon, Copy01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Fragment, useState } from 'react'
import type { AgentState } from '../../../shared/agents'
import {
  commandSegments,
  displayArgument,
  displayCommand,
  splitArguments,
} from '../../../shared/launch-command'
import {
  CLAUDE_ROLE_DEFAULTS,
  CLAUDE_ROLES,
  claudeRoleName,
  type ClaudeRole,
  type Provider,
} from '../../../shared/providers'
import { getCodingTool } from '../../../shared/tools'
import {
  effortsOf,
  leavesRoles,
  modelGroups,
  withRole,
  type AgentDraft,
} from '../../lib/agent-draft'
import { api } from '../../lib/api'
import { useCopied } from '../../lib/copied'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from '../ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

/**
 * The models of a model picker, a group at a time, after the picked one
 * where its provider no longer offers it.
 */
function ModelItems({
  groups,
  missing,
}: {
  groups: { value: string; label: string }[][]
  missing: string | null
}) {
  const t = useMessages()
  return (
    <>
      {missing !== null && (
        <>
          <SelectGroup>
            <SelectLabel>{t.settings.agent.notOffered}</SelectLabel>
            <SelectItem value={missing}>
              <span className="font-mono text-xs">{missing}</span>
            </SelectItem>
          </SelectGroup>
          <SelectSeparator />
        </>
      )}
      {groups.map((models, index) => (
        <Fragment key={index}>
          {index > 0 && <SelectSeparator />}
          <SelectGroup>
            {models.map((model) => (
              <SelectItem
                key={model.value}
                value={model.value}
                data-testid={`agent-model-option-${model.value}`}
              >
                <span className="font-mono text-xs">{model.value}</span>
                {model.label !== model.value && (
                  <span className="text-xs text-muted-foreground">{model.label}</span>
                )}
              </SelectItem>
            ))}
          </SelectGroup>
        </Fragment>
      ))}
    </>
  )
}

/** The choice of a role's picker that leaves the role to Claude Code. */
const CLAUDE_OWN = '\u0000claude-own'

/**
 * The model one of Claude Code's roles runs: the agent's own, or where the
 * agent leaves the roles it does not map to Claude Code, Claude Code's own,
 * which the picker names greyed out and offers first; unless another is
 * picked.
 */
function RoleSelect({
  role,
  groups,
  runs,
  leaves,
  value,
  onChange,
}: {
  role: ClaudeRole
  /** The models the agent's provider offers it, a group at a time. */
  groups: { value: string; label: string }[][]
  /** The model the agent runs, which the role follows while it has none of its own. */
  runs: string | null
  /** Whether the role is left to Claude Code while it has none of its own (see `leavesRoles`). */
  leaves: boolean
  value: string | undefined
  /** Given `null` where the role is left to Claude Code. */
  onChange: (model: string | null) => void
}) {
  const t = useMessages()
  const shown = value ?? (leaves ? null : runs)
  const missing = shown !== null && !groups.some((models) => models.some((m) => m.value === shown))
  return (
    <Select
      value={shown ?? (leaves ? CLAUDE_OWN : null)}
      onValueChange={(picked) => {
        if (typeof picked === 'string') onChange(picked === CLAUDE_OWN ? null : picked)
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={
          role === 'subagent'
            ? t.settings.agent.subagentModel
            : t.settings.agent.roleModel(claudeRoleName(role))
        }
        className={cn(
          'w-full min-w-0 justify-start border-transparent px-1.5 hover:bg-muted dark:bg-transparent dark:hover:bg-muted/60',
          missing && 'text-destructive',
        )}
        data-testid={`agent-role-${role}`}
      >
        {missing && <Icon icon={AlertCircleIcon} className="size-3.5" />}
        {shown === null && leaves ? (
          <span className="truncate font-mono text-xs text-muted-foreground">
            {CLAUDE_ROLE_DEFAULTS[role]}
          </span>
        ) : (
          <span className="truncate font-mono text-xs">{shown}</span>
        )}
        <span className="flex-1" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className="w-auto min-w-64">
        {leaves && (
          <>
            <SelectGroup>
              <SelectItem value={CLAUDE_OWN} data-testid={`agent-role-own-${role}`}>
                <span className="font-mono text-xs text-muted-foreground">
                  {CLAUDE_ROLE_DEFAULTS[role]}
                </span>
              </SelectItem>
            </SelectGroup>
            <SelectSeparator />
          </>
        )}
        <ModelItems groups={groups} missing={missing ? shown : null} />
      </SelectContent>
    </Select>
  )
}

/** The models Claude Code's roles run on a provider of the user's (see `RoleSelect`). */
export function RolesField({
  draft,
  provider,
  state,
  onChange,
}: {
  draft: AgentDraft
  provider: Provider
  state: AgentState | undefined
  onChange: (draft: AgentDraft) => void
}) {
  const catalogs = useAppStore((app) => app.modelCatalogs)
  const groups = modelGroups(draft.harness, provider, state, catalogs)
  const leaves = leavesRoles(draft.harness, provider, draft.model, catalogs)
  return (
    <div className="grid grid-cols-[minmax(6rem,max-content)_minmax(0,1fr)] items-center gap-x-1 rounded-lg border border-input p-1 dark:bg-input/30">
      {CLAUDE_ROLES.map((role) => (
        <Fragment key={role}>
          <span className="pl-1.5 text-sm text-muted-foreground">{claudeRoleName(role)}</span>
          <RoleSelect
            role={role}
            groups={groups}
            runs={draft.model}
            leaves={leaves}
            value={draft.modelMap[role]}
            onChange={(model) =>
              onChange({
                ...draft,
                modelMap: withRole(draft.modelMap, role, model, draft.model, leaves),
              })
            }
          />
        </Fragment>
      ))}
    </div>
  )
}

/** The extra arguments of an agent as chips, removed with their ×, and a field that adds more. */
export function ArgsField({
  args,
  onChange,
}: {
  args: string[]
  onChange: (args: string[]) => void
}) {
  const t = useMessages()
  const [typed, setTyped] = useState('')
  const commit = () => {
    const parts = splitArguments(typed)
    if (parts.length === 0) return
    onChange([...args, ...parts])
    setTyped('')
  }
  return (
    <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1 rounded-lg border border-input px-1.5 py-1 has-[input:focus]:border-ring has-[input:focus]:ring-3 has-[input:focus]:ring-ring/50 dark:bg-input/30">
      {args.map((argument, index) => (
        <span
          // Extra arguments are positional: their texts may repeat.
          key={`${argument}-${index}`}
          className="inline-flex h-6 max-w-full items-center gap-1 rounded-md bg-muted pr-0.5 pl-1.5 font-mono text-xs"
        >
          <span className="truncate">{displayArgument(argument)}</span>
          <button
            type="button"
            aria-label={t.settings.agent.removeArgument(argument)}
            className="flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            onClick={() => onChange(args.filter((_, at) => at !== index))}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Backspace' && typed === '' && args.length > 0) {
            onChange(args.slice(0, -1))
          }
        }}
        onBlur={commit}
        placeholder={args.length === 0 ? t.settings.agent.addArgumentsPlaceholder : ''}
        spellCheck={false}
        aria-label={t.settings.agent.addArguments}
        className="h-6 min-w-24 flex-1 bg-transparent px-1 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground"
        data-testid="agent-args"
      />
    </div>
  )
}

/** The button that copies a command, and says for a moment that it did. */
function CopyCommandButton({ command }: { command: string }) {
  const t = useMessages()
  const [copied, markCopied] = useCopied()
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={t.settings.agent.copyCommand}
            onClick={() => {
              api.writeClipboardText(command)
              markCopied()
            }}
            data-testid="agent-command-copy"
          />
        }
      >
        <Icon icon={copied ? Tick02Icon : Copy01Icon} />
      </TooltipTrigger>
      <TooltipContent>
        {copied ? t.settings.agent.copied : t.settings.agent.copyCommand}
      </TooltipContent>
    </Tooltip>
  )
}

/** The command an agent's new sessions run, in small type, with a button that copies it. */
export function CommandLine({
  draft,
  provider,
  state,
}: {
  draft: AgentDraft
  provider: Provider | undefined
  state: AgentState | undefined
}) {
  const yoloMode = useAppStore((app) => app.launchSettings?.yoloMode ?? true)
  const catalogs = useAppStore((app) => app.modelCatalogs)
  const segments = commandSegments({
    tool: draft.harness,
    program: getCodingTool(draft.harness).command,
    yoloMode,
    settings: {
      enabled: draft.enabled,
      model: draft.model,
      effort: draft.effort,
      extraArgs: draft.extraArgs,
    },
    modelEfforts:
      draft.model === null ? [] : effortsOf(draft.harness, draft.model, provider, state, catalogs),
    defaultEfforts: effortsOf(draft.harness, null, provider, state, catalogs),
  })
  const command = displayCommand(segments)
  const args = segments.flatMap((segment) => segment.args.map(displayArgument))
  return (
    <div className="flex min-w-0 items-start gap-1 rounded-lg bg-muted/60 py-1.5 pr-1 pl-2.5">
      <code
        className="min-w-0 flex-1 py-0.5 font-mono text-xs text-muted-foreground select-text"
        data-testid="agent-command"
      >
        {args.map((argument, index) => (
          // Positional: the same argument may come twice.
          <Fragment key={index}>
            {index > 0 && ' '}
            {/* A line breaks between arguments, and within one only where it is wider than a line. */}
            <span className="inline-block max-w-full break-all">{argument}</span>
          </Fragment>
        ))}
      </code>
      <CopyCommandButton command={command} />
    </div>
  )
}

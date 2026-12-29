import {
  ArrowRight01Icon,
  Cancel01Icon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  WorkflowCircle05Icon,
} from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { chatAgent, usableChatAgents, type SavedSessionInfo } from '../../shared/chats'
import { agentTitleText } from '../../shared/agent-models'
import type { Project } from '../../shared/ipc'
import { agentName } from '../../shared/providers'
import { parseRemotePath, remotePath } from '../../shared/remote'
import type { CodingToolId } from '../../shared/tools'
import {
  defaultNestedBase,
  initialWorktreeChoices,
  nestedRepositoryTree,
  repositoriesIn,
  type NestedRepositoryNode,
  type NestedRepositoryOption,
  type NewWorktreeOptions,
  type NewWorktreeOptionsResult,
} from '../../shared/worktrees'
import { hasUntransliterableText, worktreeBranchName } from '../../shared/worktree-names'
import { useAgentTitle } from '../lib/agent-title'
import { api } from '../lib/api'
import { rich, useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import {
  errorMessage,
  focusAfterOverlay,
  useAppStore,
  warnAboutWorktree,
  type NewWorktreeRequest,
} from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { Icon } from './icon'
import { Spinner } from './ui/spinner'
import { AgentTitleColumns, AgentTitleInline } from './agent-title'
import { ProjectGlyph } from './project-glyph'
import { AgentIcon, MarkedAgentIcon } from './provider-icon'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from './ui/combobox'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from './ui/dialog'
import { Kbd } from './ui/kbd'
import { Label } from './ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'

/** The small rounded buttons of the dialog's agent and Advanced choices. */
const CHIP = 'rounded-full'

/**
 * Why a name gets a random branch, when it does but is not blank: it has
 * text that cannot become ASCII, or it becomes nothing, as when it is only
 * symbols.
 */
function randomBranchReason(name: string): 'non-ascii' | 'no-letters' | null {
  if (name.trim() === '' || hasUntransliterableText(name)) return null
  return worktreeBranchName(name) === null ? 'no-letters' : null
}

/** The branch the name gives, or why the branch will be named at random. */
function BranchHint({ name }: { name: string }) {
  const t = useMessages()
  const branch = worktreeBranchName(name)
  const reason = randomBranchReason(name)
  return (
    <p
      className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
      data-testid="worktree-branch-hint"
    >
      {branch !== null ? (
        <>
          <Icon icon={WorkflowCircle05Icon} className="size-3.5 shrink-0" />
          <span className="truncate font-mono text-foreground/80" data-user-text="">
            {branch}
          </span>
        </>
      ) : (
        <>
          <Icon icon={ShuffleIcon} className="size-3.5 shrink-0" />
          <span className="truncate">
            {reason === 'non-ascii'
              ? t.worktrees.new.cannotSpell
              : reason === 'no-letters'
                ? t.worktrees.new.noLetters
                : t.worktrees.new.randomName}
          </span>
        </>
      )}
    </p>
  )
}

/** What the user chose for an inner repository. */
interface NestedChoice {
  included: boolean
  base: string | null
  /** The base branch was picked by hand, so it no longer follows the project's. */
  manual: boolean
}

function BranchSelect({
  branches,
  value,
  onChange,
  disabled,
  label,
  testId,
  missing = false,
}: {
  branches: readonly string[]
  value: string | null
  onChange: (value: string | null) => void
  disabled: boolean
  label: string
  testId: string
  /** No branch is chosen yet, which Hoot marks. */
  missing?: boolean
}) {
  const t = useMessages()
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        className={cn('w-full min-w-0', missing && 'border-destructive')}
        aria-label={label}
        aria-invalid={missing}
        data-testid={testId}
      >
        <SelectValue placeholder={t.worktrees.new.chooseBranch} data-user-text="" />
      </SelectTrigger>
      <SelectContent data-testid={`${testId}-options`}>
        <SelectGroup>
          {branches.map((branch) => (
            <SelectItem key={branch} value={branch} data-user-text="">
              {branch}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** A project the dialog can make a worktree in, by its root as the window knows it. */
type DialogProject = Pick<Project, 'root' | 'name' | 'icon'>

/** An agent the dialog can open the new worktree's session with. */
interface AgentChoice {
  id: string
  name: string
  /** The model and effort level its title shows; `null` where not known. */
  model: string | null
  effort: string | null
  harness: CodingToolId
  /** Whether a new session starts with it when none is picked. */
  isDefault: boolean
  icon: (className: string) => ReactNode
}

/**
 * The agents a new worktree of a project can open its session with, in the
 * menus' order: this computer's usable agents, or for another computer's
 * project, that computer's, as its menus list them. Each is titled with the
 * model it runs and its effort level.
 */
function useAgentChoices(projectRoot: string): AgentChoice[] {
  const computerId = parseRemotePath(projectRoot)?.computerId ?? null
  const tools = useAppStore((state) => state.tools)
  const providers = useAppStore((state) => state.providers)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const titleOf = useAgentTitle()
  const remoteAgents = useRemoteStore((state) =>
    computerId === null
      ? undefined
      : state.remote?.computers.find((computer) => computer.id === computerId)?.agents,
  )
  return useMemo(() => {
    if (computerId !== null) {
      return (remoteAgents ?? []).map((agent) => ({
        id: agent.id,
        name: agent.name,
        model: agent.model,
        effort: agent.effort,
        harness: agent.harness,
        isDefault: agent.isDefault,
        icon: (className: string) => (
          <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className={className} />
        ),
      }))
    }
    if (providers === null) return []
    const marked = chatAgent(tools, providers, launchSettings)
    return usableChatAgents(tools, providers, launchSettings).map((agent) => {
      const title = titleOf(agent)
      return {
        id: agent.id,
        name: agentName(agent, providers),
        model: title.model,
        effort: title.effort,
        harness: agent.harness,
        isDefault: marked?.id === agent.id,
        icon: (className: string) => (
          <AgentIcon toolId={agent.harness} providerId={agent.providerId} className={className} />
        ),
      }
    })
  }, [computerId, remoteAgents, tools, providers, launchSettings, titleOf])
}

/** The agent the dialog picks at first: the Default one, else the first. */
function defaultChoice(choices: readonly AgentChoice[]): AgentChoice | undefined {
  return choices.find((choice) => choice.isDefault) ?? choices[0]
}

/** The agent choices of the dialog, by their ids, each titled with its model and effort level. */
function AgentPicker({
  choices,
  value,
  onChange,
}: {
  choices: AgentChoice[]
  value: string
  onChange: (agentId: string) => void
}) {
  const t = useMessages()
  const selected = choices.find((agent) => agent.id === value) ?? choices[0]
  if (selected === undefined) return null

  return (
    <Combobox
      items={choices}
      value={selected}
      onValueChange={(agent: AgentChoice | null) => {
        if (agent !== null) onChange(agent.id)
      }}
      itemToStringLabel={(agent: AgentChoice) =>
        agentTitleText({ model: agent.model, effort: agent.effort }, agent.name)
      }
      isItemEqualToValue={(item: AgentChoice, current: AgentChoice) => item.id === current.id}
      autoHighlight
    >
      <ComboboxTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={CHIP}
            aria-label={t.common.agentIs(
              agentTitleText({ model: selected.model, effort: selected.effort }, selected.name),
            )}
            data-testid="worktree-agent-button"
            data-tool={selected.harness}
            data-agent={selected.id}
          />
        }
      >
        {selected.icon('size-3.5')}
        <AgentTitleInline
          model={selected.model}
          effort={selected.effort}
          fallback={selected.name}
        />
      </ComboboxTrigger>
      <ComboboxContent className="w-80">
        <ComboboxInput
          showTrigger={false}
          placeholder={t.worktrees.new.chooseAgent}
          aria-label={t.common.agent}
          data-testid="worktree-agent-search"
        />
        <ComboboxEmpty>{t.common.noMatches}</ComboboxEmpty>
        <ComboboxList>
          {(agent: AgentChoice) => (
            <ComboboxItem
              key={agent.id}
              value={agent}
              data-testid={`worktree-dialog-agent-${agent.id}`}
            >
              {agent.icon('size-4')}
              <AgentTitleColumns model={agent.model} effort={agent.effort} fallback={agent.name} />
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/**
 * The projects of the computer a project is of, which the dialog can make a
 * worktree in instead: this computer's, in the sidebar's order, or another
 * computer's, as its group lists them.
 */
function useProjectsBeside(projectRoot: string): DialogProject[] {
  const computerId = parseRemotePath(projectRoot)?.computerId ?? null
  const local = useAppStore((state) => state.projects)
  const listed = useRemoteStore((state) =>
    computerId === null
      ? undefined
      : state.remote?.computers.find((computer) => computer.id === computerId)?.projects,
  )
  return useMemo(
    () =>
      computerId === null
        ? local
        : (listed ?? []).map((project) => ({
            root: remotePath(computerId, project.root),
            name: project.name,
            icon: project.icon,
          })),
    [computerId, local, listed],
  )
}

/** The projects the dialog can make a worktree in: those of the computer the project is of. */
function ProjectPicker({
  projects,
  value,
  onChange,
  disabled,
}: {
  projects: DialogProject[]
  value: DialogProject
  onChange: (project: DialogProject) => void
  disabled: boolean
}) {
  const t = useMessages()
  return (
    <Combobox
      items={projects}
      value={value}
      onValueChange={(project: DialogProject | null) => {
        if (project !== null) onChange(project)
      }}
      itemToStringLabel={(project: DialogProject) => project.name}
      isItemEqualToValue={(item: DialogProject, current: DialogProject) =>
        item.root === current.root
      }
      autoHighlight
    >
      <ComboboxTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className={CHIP}
            aria-label={t.common.projectIs(value.name)}
            disabled={disabled}
            data-testid="worktree-project-button"
          />
        }
      >
        <ProjectGlyph icon={value.icon} className="size-3.5 text-muted-foreground" />
        <span data-path="">{value.name}</span>
      </ComboboxTrigger>
      <ComboboxContent className="w-64">
        <ComboboxInput
          showTrigger={false}
          placeholder={t.worktrees.new.setProject}
          aria-label={t.common.project}
          data-testid="worktree-project-search"
        />
        <ComboboxEmpty>{t.common.noMatches}</ComboboxEmpty>
        <ComboboxList>
          {(project: DialogProject) => (
            <ComboboxItem
              key={project.root}
              value={project}
              data-testid="worktree-dialog-project"
              data-project-root={project.root}
            >
              <ProjectGlyph icon={project.icon} className="text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" data-path="">
                {project.name}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/**
 * The look of a checkbox in its mixed state, which a folder's shows while
 * only some of its repositories are included: filled as when it is checked,
 * with a dash in place of the tick. base-nova's Checkbox has no look of its own
 * for it. The fill switches with the tick instead of fading around it.
 */
const TREE_CHECKBOX = cn(
  'transition-none',
  'data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground dark:data-indeterminate:bg-primary',
  'data-indeterminate:[&_svg]:hidden data-indeterminate:before:absolute data-indeterminate:before:h-0.5 data-indeterminate:before:w-2 data-indeterminate:before:rounded-full data-indeterminate:before:bg-current',
)

/** How far a row of the tree of inner repositories is in: under the name of the row it is under. */
const TREE_INDENT_REM = 1.5

/**
 * The checkbox state of repositories, which a checkbox that includes them all
 * at once shows: checked while all of those with commits are included, mixed
 * while only some are, unchecked while none are.
 */
function inclusionOf(
  repositories: readonly NestedRepositoryOption[],
  nested: Record<string, NestedChoice>,
) {
  const includable = repositories.filter((repository) => repository.hasCommits)
  const included = includable.filter(
    (repository) => nested[repository.relativePath]?.included,
  ).length
  return {
    includable,
    checked: includable.length > 0 && included === includable.length,
    indeterminate: included > 0 && included < includable.length,
  }
}

/** The rows of the tree of inner repositories, top to bottom, each with how far in it is. */
function treeRows(
  nodes: readonly NestedRepositoryNode[],
  depth: number,
): Array<{ node: NestedRepositoryNode; depth: number }> {
  return nodes.flatMap((node) => [{ node, depth }, ...treeRows(node.children, depth + 1)])
}

/**
 * A row of the tree of inner repositories: a repository, with its base
 * branch, or a folder of several. Its checkbox includes, or leaves out, every
 * repository with commits that the row holds: its own, if any, and those
 * under it.
 */
function NestedRepositoryRow({
  node,
  depth,
  nested,
  disabled,
  onInclude,
  onBaseChange,
}: {
  node: NestedRepositoryNode
  /** How many rows it is under, counting the list's own checkbox. */
  depth: number
  nested: Record<string, NestedChoice>
  disabled: boolean
  onInclude: (repositories: readonly NestedRepositoryOption[], included: boolean) => void
  onBaseChange: (repository: NestedRepositoryOption, base: string | null) => void
}) {
  const t = useMessages()
  const { repository } = node
  const id = `nested-${node.relativePath}`
  const { includable, checked, indeterminate } = inclusionOf(repositoriesIn(node), nested)
  const choice = repository === null ? null : nested[repository.relativePath]!
  return (
    <li
      // As tall as a row with a branch.
      className="grid min-h-8 grid-cols-[minmax(0,1fr)_minmax(0,11rem)] items-center gap-3"
      data-testid={repository === null ? 'worktree-nested-folder' : 'worktree-nested'}
      data-relative-path={node.relativePath}
      data-has-commits={repository?.hasCommits}
    >
      <Label
        htmlFor={id}
        className="min-w-0 font-normal not-has-data-disabled:cursor-pointer"
        style={{ paddingInlineStart: `${depth * TREE_INDENT_REM}rem` }}
      >
        <Checkbox
          id={id}
          checked={checked}
          indeterminate={indeterminate}
          disabled={disabled || includable.length === 0}
          onCheckedChange={(value) => onInclude(includable, value)}
          className={TREE_CHECKBOX}
          data-testid={
            repository === null ? 'worktree-nested-folder-checkbox' : 'worktree-nested-checkbox'
          }
        />
        <span className="truncate font-mono text-xs" data-path="" title={node.relativePath}>
          {repository === null ? `${node.label}/` : node.label}
        </span>
      </Label>
      {repository === null || choice === null ? null : repository.hasCommits ? (
        <BranchSelect
          branches={repository.branches}
          value={choice.base}
          onChange={(base) => onBaseChange(repository, base)}
          disabled={disabled || !choice.included}
          label={t.worktrees.new.baseBranchOf(repository.relativePath)}
          testId="worktree-nested-base-select"
          missing={choice.included && choice.base === null}
        />
      ) : (
        <span className="text-xs text-muted-foreground" data-testid="worktree-nested-reason">
          {t.worktrees.new.noCommits}
        </span>
      )}
    </li>
  )
}

/**
 * The inner repositories the dialog offers, in a tree by folder (see
 * `nestedRepositoryTree`). With more than one, the list's own checkbox, at
 * its label, includes or leaves out all of them at once.
 */
function NestedRepositoryList({
  repositories,
  nested,
  disabled,
  onInclude,
  onBaseChange,
}: {
  repositories: readonly NestedRepositoryOption[]
  nested: Record<string, NestedChoice>
  disabled: boolean
  onInclude: (repositories: readonly NestedRepositoryOption[], included: boolean) => void
  onBaseChange: (repository: NestedRepositoryOption, base: string | null) => void
}) {
  const t = useMessages()
  const rows = useMemo(() => treeRows(nestedRepositoryTree(repositories), 0), [repositories])
  const all = repositories.length > 1
  const { includable, checked, indeterminate } = inclusionOf(repositories, nested)
  // Under the name of the list's checkbox, as the rows are.
  const indent = { paddingInlineStart: all ? `${TREE_INDENT_REM}rem` : undefined }
  return (
    <div className="grid gap-2">
      {all ? (
        <Label htmlFor="nested-all" className="not-has-data-disabled:cursor-pointer">
          <Checkbox
            id="nested-all"
            checked={checked}
            indeterminate={indeterminate}
            disabled={disabled || includable.length === 0}
            onCheckedChange={(value) => onInclude(includable, value)}
            className={TREE_CHECKBOX}
            data-testid="worktree-nested-all-checkbox"
          />
          {t.worktrees.new.nested}
        </Label>
      ) : (
        <Label>{t.worktrees.new.nested}</Label>
      )}
      <p className="text-xs text-muted-foreground" style={indent}>
        {t.worktrees.new.nestedNote}
      </p>
      <ul className="grid gap-2" data-testid="worktree-nested-list">
        {rows.map(({ node, depth }) => (
          <NestedRepositoryRow
            key={node.relativePath}
            node={node}
            depth={depth + (all ? 1 : 0)}
            nested={nested}
            disabled={disabled}
            onInclude={onInclude}
            onBaseChange={onBaseChange}
          />
        ))}
      </ul>
    </div>
  )
}

/**
 * The form of the new worktree dialog for a project, usable before its
 * options arrive: only Advanced and Create wait for the branches and inner
 * repositories that `options` carries, while the name, the branch it gives
 * and the agent work at once.
 */
function NewWorktreeForm({
  projectRoot,
  sourceName,
  name,
  onNameChange,
  agents,
  agent,
  onAgentChange,
  options,
  onCreatingChange,
  onDone,
}: {
  projectRoot: string
  /** The name of the worktree the new one is made from, as its row shows it; `null` for none. */
  sourceName: string | null
  name: string
  onNameChange: (name: string) => void
  agents: AgentChoice[]
  /** The agent's id. */
  agent: string
  onAgentChange: (agent: string) => void
  /** The project's branches and inner repositories, or `null` while they load. */
  options: NewWorktreeOptions | null
  onCreatingChange: (creating: boolean) => void
  onDone: () => void
}) {
  const t = useMessages()
  // The choices to make, from the project's own branches, or those of the
  // worktree the new one is made from, once Git has given them: kept with
  // the options they were made from, so that the first options to arrive
  // replace them.
  const [choices, setChoices] = useState<{
    from: NewWorktreeOptions | null
    base: string | null
    nested: Record<string, NestedChoice>
    advancedOpen: boolean
  }>({ from: null, base: null, nested: {}, advancedOpen: false })
  if (options !== null && choices.from !== options) {
    const initial = initialWorktreeChoices(options)
    const nested = Object.fromEntries(
      Object.entries(initial.nested).map(([relativePath, choice]) => [
        relativePath,
        { ...choice, manual: false } satisfies NestedChoice,
      ]),
    )
    // Advanced opens by itself while a base branch cannot be told, to be picked,
    // and stays open if the user opened it while the options loaded.
    const undecided =
      initial.base === null ||
      Object.values(nested).some((choice) => choice.included && choice.base === null)
    setChoices({
      from: options,
      base: initial.base,
      nested,
      advancedOpen: choices.advancedOpen || undecided,
    })
  }
  const { base, nested, advancedOpen } = choices
  const setAdvancedOpen = (open: boolean) =>
    setChoices((current) => ({ ...current, advancedOpen: open }))
  const [submodules, setSubmodules] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const openCreatedSession = useAppStore((state) => state.openCreatedSession)

  const included =
    options?.nested.filter((repository) => nested[repository.relativePath]?.included) ?? []
  const undecided =
    options !== null &&
    (base === null || included.some((repository) => nested[repository.relativePath]!.base === null))

  const participants = useMemo(
    () => [
      ...(base === null ? [] : [{ relativePath: '', base }]),
      ...(options?.nested.flatMap((repository) => {
        const choice = nested[repository.relativePath]
        return choice?.included && choice.base !== null
          ? [{ relativePath: repository.relativePath, base: choice.base }]
          : []
      }) ?? []),
    ],
    [base, nested, options],
  )
  useEffect(() => {
    let current = true
    void api
      .getWorktreeSubmodules(projectRoot, participants)
      .catch(() => [])
      .then((paths) => {
        if (current) setSubmodules(paths)
      })
    return () => {
      current = false
    }
  }, [participants, projectRoot])

  const canCreate = !creating && options !== null && base !== null && !undecided
  const summary =
    options === null
      ? null
      : [
          base === null ? t.worktrees.new.chooseBase : t.worktrees.new.from(base),
          ...(included.length > 0
            ? [
                t.worktrees.new.with(
                  included.map((repository) => repository.relativePath).join(t.common.listComma),
                ),
              ]
            : []),
        ].join(' · ')

  const changeBase = (value: string | null) =>
    setChoices((current) => ({
      ...current,
      base: value,
      // Inner repositories whose base was not picked by hand follow the project's.
      nested: Object.fromEntries(
        (options?.nested ?? []).map((repository) => {
          const choice = current.nested[repository.relativePath]!
          return [
            repository.relativePath,
            choice.manual ? choice : { ...choice, base: defaultNestedBase(repository, value) },
          ]
        }),
      ),
    }))

  const create = async (event?: { preventDefault(): void }) => {
    event?.preventDefault()
    if (!canCreate || base === null) return
    setCreating(true)
    onCreatingChange(true)
    setError(null)
    const result = await api
      .createWorktree({
        projectRoot,
        name,
        agentId: agent,
        base,
        nested: included.map((repository) => ({
          relativePath: repository.relativePath,
          base: nested[repository.relativePath]!.base!,
        })),
      })
      .catch((thrown: unknown) => ({ ok: false as const, message: errorMessage(thrown) }))
    setCreating(false)
    onCreatingChange(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    if (result.warning) warnAboutWorktree(result.warning)
    const session: SavedSessionInfo = result.session
    openCreatedSession(session)
    onDone()
  }

  return (
    <form onSubmit={(event) => void create(event)}>
      <div className="grid gap-2 px-4 pt-4 pb-3" data-testid="new-worktree-fields">
        <input
          value={name}
          onChange={(event) => {
            onNameChange(event.target.value)
            setError(null)
          }}
          onKeyDown={(event) => {
            // Enter creates, also while the name is blank, which takes a random one.
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) void create(event)
          }}
          disabled={creating}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder={t.worktrees.new.namePlaceholder}
          aria-label={t.common.name}
          data-testid="worktree-name-input"
          className="w-full bg-transparent text-lg font-semibold outline-none placeholder:text-muted-foreground/60"
        />
        <BranchHint name={name} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
        <AgentPicker choices={agents} value={agent} onChange={onAgentChange} />
        <Button
          type="button"
          variant={advancedOpen ? 'secondary' : 'outline'}
          size="xs"
          className={cn(CHIP, 'max-w-72', undecided && 'text-destructive')}
          onClick={() => setAdvancedOpen(!advancedOpen)}
          aria-expanded={advancedOpen}
          data-testid="worktree-advanced-button"
        >
          <Icon icon={SlidersHorizontalIcon} className="size-3.5" />
          <span className="min-w-0 truncate">
            {advancedOpen || summary === null ? t.worktrees.new.advanced : summary}
          </span>
        </Button>
      </div>

      {error !== null && (
        <p
          className="mx-4 mb-3 max-h-40 overflow-auto rounded-md bg-destructive/10 px-3 py-2 font-mono text-xs whitespace-pre-wrap text-destructive"
          role="alert"
          data-path=""
          data-testid="worktree-create-error"
        >
          {error}
        </p>
      )}

      {advancedOpen && (
        <div
          className="max-h-[40vh] overflow-y-auto border-t pl-4 scrollbar-pr-4 fade-y-3/popover"
          data-testid="worktree-advanced"
        >
          {options === null ? (
            <p
              className="flex items-center gap-2 text-xs text-muted-foreground"
              data-testid="new-worktree-loading"
            >
              <Spinner />
              {t.worktrees.new.looking}
            </p>
          ) : (
            <div className="grid gap-4">
              <div className="grid gap-2">
                <Label>{t.worktrees.new.base}</Label>
                <BranchSelect
                  branches={options.branches}
                  value={base}
                  onChange={changeBase}
                  disabled={creating}
                  label={t.worktrees.new.base}
                  testId="worktree-base-select"
                  missing={base === null}
                />
                {base === null && (
                  <p className="text-xs text-destructive" data-testid="worktree-base-missing">
                    {rich(
                      t.worktrees.new.noBranch(
                        sourceName === null ? (
                          t.worktrees.new.mainWorktree
                        ) : (
                          <span data-user-text="">{sourceName}</span>
                        ),
                      ),
                    )}
                  </p>
                )}
              </div>

              {options.nested.length > 0 && (
                <NestedRepositoryList
                  repositories={options.nested}
                  nested={nested}
                  disabled={creating}
                  onInclude={(repositories, value) =>
                    setChoices((current) => ({
                      ...current,
                      nested: {
                        ...current.nested,
                        ...Object.fromEntries(
                          repositories.map((repository) => [
                            repository.relativePath,
                            { ...current.nested[repository.relativePath]!, included: value },
                          ]),
                        ),
                      },
                    }))
                  }
                  onBaseChange={(repository, value) =>
                    setChoices((current) => ({
                      ...current,
                      nested: {
                        ...current.nested,
                        [repository.relativePath]: {
                          ...current.nested[repository.relativePath]!,
                          base: value,
                          manual: true,
                        },
                      },
                    }))
                  }
                />
              )}

              {submodules.length > 0 && (
                <div
                  className="grid gap-1 text-xs text-muted-foreground"
                  data-testid="worktree-submodules"
                >
                  <span>{t.worktrees.new.submodules}</span>
                  <ul className="grid gap-0.5">
                    {submodules.map((submodule) => (
                      <li
                        key={submodule}
                        className="font-mono text-foreground"
                        data-path=""
                        data-testid="worktree-submodule"
                      >
                        {submodule}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <DialogFooter className="m-0 flex-row items-center justify-end gap-3 px-4 py-3 sm:flex-row">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {rich(t.worktrees.new.toCreate(<Kbd>Enter</Kbd>))}
        </span>
        <Button type="submit" size="sm" disabled={!canCreate} data-testid="worktree-create">
          {creating && <Spinner />}
          {creating ? t.worktrees.new.creating : t.worktrees.new.create}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Loads the options of a project's new worktree dialog, then shows its form;
 * for the project the dialog opened for, made from the worktree it was
 * opened `from`, if any.
 */
function NewWorktreeContent({
  initialProject,
  from,
  busy,
  onCreatingChange,
  onDone,
}: {
  initialProject: DialogProject
  from: NewWorktreeRequest['from']
  busy: boolean
  onCreatingChange: (creating: boolean) => void
  onDone: () => void
}) {
  const t = useMessages()
  const projects = useProjectsBeside(initialProject.root)
  // The agents are those of the computer the projects are of.
  const agents = useAgentChoices(initialProject.root)
  const [chosen, setChosen] = useState(initialProject)
  // A picked project that leaves the list gives way to the first one.
  const project = projects.find((candidate) => candidate.root === chosen.root) ?? projects[0]
  // Kept when another project is picked, as the agent the user picked is.
  const [name, setName] = useState('')
  const [agent, setAgent] = useState<string>(() => defaultChoice(agents)?.id ?? '')
  const [loaded, setLoaded] = useState<
    { root: string; options: NewWorktreeOptionsResult } | { root: string; error: string } | null
  >(null)
  const root = project?.root ?? null
  // Another project picked has none of the worktree's branches.
  const source = root === initialProject.root ? from : null
  const sourcePath = source?.path
  useEffect(() => {
    if (root === null) return
    let current = true
    void api.getNewWorktreeOptions(root, sourcePath).then(
      (options) => {
        if (current) setLoaded({ root, options })
      },
      (error: unknown) => {
        if (current) setLoaded({ root, error: errorMessage(error) })
      },
    )
    return () => {
      current = false
    }
  }, [root, sourcePath])
  const result = loaded !== null && loaded.root === root ? loaded : null
  const options =
    result !== null && !('error' in result) && result.options.ok ? result.options.options : null
  // Why the dialog cannot make a worktree here, once that is known.
  const problem =
    result === null
      ? null
      : 'error' in result
        ? result.error
        : result.options.ok
          ? null
          : result.options.message

  if (project === undefined) return null
  return (
    <>
      <div className="flex items-center gap-1.5 px-4 pt-3">
        <ProjectPicker projects={projects} value={project} onChange={setChosen} disabled={busy} />
        <Icon icon={ArrowRight01Icon} className="size-3.5 text-muted-foreground" />
        <DialogTitle className="text-sm font-normal" data-testid="new-worktree-title">
          {t.worktrees.new.title}
        </DialogTitle>
        <div className="flex-1" />
        <DialogClose
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t.common.close}
              disabled={busy}
              data-testid="worktree-close"
            />
          }
        >
          <Icon icon={Cancel01Icon} />
        </DialogClose>
      </div>
      {problem === null ? (
        <NewWorktreeForm
          key={project.root}
          projectRoot={project.root}
          sourceName={source?.name ?? null}
          name={name}
          onNameChange={setName}
          agents={agents}
          agent={
            // The agent picked while it can be used, else the one the picker shows.
            agents.find((choice) => choice.id === agent)?.id ?? defaultChoice(agents)?.id ?? ''
          }
          onAgentChange={setAgent}
          options={options}
          onCreatingChange={onCreatingChange}
          onDone={onDone}
        />
      ) : (
        <p
          className="px-4 py-3 text-sm text-destructive"
          data-path=""
          data-testid="new-worktree-unavailable"
        >
          {problem}
        </p>
      )}
    </>
  )
}

/**
 * The New Worktree dialog: the project, a name that may be blank, the agent to
 * open a session with, and under Advanced the base branches and the inner
 * repositories to bring along: by default, from the project's own folder, or
 * for a new worktree made from another, the same repositories as that one,
 * each from the branch it has checked out there. While the worktree is being
 * created, the dialog says so, stays open, and closes only once it is made.
 */
export function NewWorktreeDialog() {
  const request = useAppStore((state) => state.newWorktree)
  const close = useAppStore((state) => state.closeNewWorktreeDialog)
  // Kept while the dialog fades out after it closes.
  const [shown, setShown] = useState<NewWorktreeRequest | null>(null)
  if (request !== null && request !== shown) setShown(request)
  const creating = useRef(false)
  const [busy, setBusy] = useState(false)
  const projects = useProjectsBeside(shown?.projectRoot ?? '')
  const project = projects.find((candidate) => candidate.root === shown?.projectRoot)

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !creating.current) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="gap-0 p-0 sm:max-w-xl"
        finalFocus={focusAfterOverlay}
        data-testid="new-worktree-dialog"
        data-creating={busy}
      >
        {project !== undefined && shown !== null && (
          <NewWorktreeContent
            // Afresh for each project or worktree it opens for.
            key={shown.from?.path ?? project.root}
            initialProject={project}
            from={shown.from}
            busy={busy}
            onCreatingChange={(value) => {
              creating.current = value
              setBusy(value)
            }}
            onDone={close}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

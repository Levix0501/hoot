import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { AlertCircleIcon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { AgentState } from '../../../shared/agents'
import { chatAgent } from '../../../shared/chats'
import {
  agentName,
  canRun,
  type Agent,
  type Provider,
  type ProvidersState,
} from '../../../shared/providers'
import { CODING_TOOL_IDS, getCodingTool, type CodingToolId } from '../../../shared/tools'
import {
  draftChange,
  draftOf,
  draftOnHarness,
  draftOnProvider,
  draftWithModel,
  mapsRoles,
  shownDraft,
  typedName,
  type AgentDraft,
} from '../../lib/agent-draft'
import { agentRowStatus } from '../../lib/agent-status'
import { api } from '../../lib/api'
import { useHarnesses } from '../../lib/harnesses'
import { useMessages } from '../../lib/messages'
import { startNote, useHarnessState, useProvider } from '../../lib/model-sources'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { leaveForms, openFormOver } from '../../store/form-store'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Input } from '../ui/input'
import { RadioGroup } from '../ui/radio-group'
import { Spinner } from '../ui/spinner'
import { ArgsField, CommandLine, RolesField } from './agent-fields'
import { FormDelete, FormPage } from './form-page'
import { ModelField, type ModelChoice } from './model-field'
import { Field } from './provider-fields'

/** Before they are known. */
const NO_PROVIDERS: ProvidersState = { providers: [], agents: [] }

const TILE =
  'flex h-9 min-w-0 items-center gap-2 rounded-lg border px-2.5 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
const TILE_PICKED = 'border-primary bg-muted/60 inset-ring inset-ring-primary'

/**
 * A harness that is not installed, which a press installs where Hoot can: it
 * is one to pick once it is there. `picked` is the one of an agent whose
 * harness was uninstalled.
 */
function InstallTile({ harness, picked }: { harness: AgentState; picked: boolean }) {
  const t = useMessages()
  const target = useAppStore((state) => state.agents?.installTarget ?? null)
  const installAgent = useAppStore((state) => state.installAgent)
  const retry = useAppStore((state) => state.retryAgentOperation)
  const { id } = harness
  const status = agentRowStatus(harness, target).kind
  const failed = harness.operation?.status === 'failed'
  const installs = failed || status === 'install'
  let end: ReactNode
  if (status === 'waiting' || status === 'running') end = <Spinner className="size-3.5" />
  else if (!installs) end = t.settings.agent.notInstalled
  else {
    end = (
      <span
        className={cn('flex items-center gap-1', failed ? 'text-destructive' : 'text-foreground')}
      >
        {failed && (
          <>
            <Icon icon={AlertCircleIcon} className="size-3.5" />
            <span className="sr-only">{t.settings.agents.failed.install}</span>
          </>
        )}
        {t.settings.agents.install}
      </span>
    )
  }
  return (
    <button
      type="button"
      disabled={!installs}
      onClick={() => (failed ? retry(id) : installAgent(id))}
      className={cn(
        TILE,
        'border-dashed text-muted-foreground enabled:cursor-pointer enabled:hover:bg-muted/60',
        picked && TILE_PICKED,
      )}
      data-testid={`agent-harness-install-${id}`}
    >
      <ToolIcon toolId={id} className="size-4 shrink-0 opacity-50" />
      <span className="min-w-0 flex-1 truncate">{getCodingTool(id).label}</span>
      <span className="flex shrink-0 text-xs">{end}</span>
    </button>
  )
}

/** The harness that runs an agent: those installed to pick, the others to install from here. */
function HarnessField({
  value,
  onChange,
}: {
  value: CodingToolId
  onChange: (harness: CodingToolId) => void
}) {
  const t = useMessages()
  const { installed, notInstalled } = useHarnesses()
  const missing = new Map(notInstalled.map((harness) => [harness.id, harness]))
  return (
    <RadioGroup
      value={installed.some(({ id }) => id === value) ? value : null}
      onValueChange={(id) => onChange(id as CodingToolId)}
      // The second column takes from the first what its longer names need.
      className="grid-cols-[minmax(0,1fr)_minmax(max-content,1fr)]"
      aria-label={t.settings.agent.harness}
      data-testid="agent-harness"
    >
      {CODING_TOOL_IDS.map((id) => {
        const harness = missing.get(id)
        if (harness !== undefined) {
          return <InstallTile key={id} harness={harness} picked={id === value} />
        }
        return (
          <RadioPrimitive.Root
            key={id}
            value={id}
            className={cn(TILE, 'cursor-pointer hover:bg-muted/60', id === value && TILE_PICKED)}
            data-testid={`agent-harness-${id}`}
          >
            <ToolIcon toolId={id} className="size-4 shrink-0" />
            <span className="truncate">{getCodingTool(id).label}</span>
          </RadioPrimitive.Root>
        )
      })}
    </RadioGroup>
  )
}

/**
 * What few agents need: arguments, and the models Claude Code's roles run on a
 * provider of the user's; and the command its new sessions run. It is open at
 * first where an agent has any of these.
 */
function Advanced({
  draft,
  command,
  provider,
  onChange,
}: {
  draft: AgentDraft
  /** What the command is made from, where that is not what the fields show. */
  command: AgentDraft
  provider: Provider | undefined
  onChange: (draft: AgentDraft) => void
}) {
  const t = useMessages()
  const state = useHarnessState(draft.harness)
  const [open, setOpen] = useState(
    draft.extraArgs.length > 0 || Object.keys(draft.modelMap).length > 0,
  )
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className="group/advanced -ml-1 flex h-7 cursor-pointer items-center gap-1 rounded-md px-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        data-testid="agent-advanced"
      >
        <Icon
          icon={ArrowRight01Icon}
          className="size-3.5 transition-transform group-data-panel-open/advanced:rotate-90"
        />
        {t.common.advanced}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-4 pt-2">
        <Field label={t.settings.agent.arguments}>
          <ArgsField
            args={draft.extraArgs}
            onChange={(extraArgs) => onChange({ ...draft, extraArgs })}
          />
        </Field>
        {provider !== undefined && mapsRoles(draft.harness, provider) && (
          <Field label={t.settings.agent.modelMapping}>
            <RolesField draft={draft} provider={provider} state={state} onChange={onChange} />
          </Field>
        )}
        <Field label={t.settings.agent.command}>
          <CommandLine draft={command} provider={provider} state={state} />
        </Field>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** An agent on a harness, moved there from another or new, by what is known now (see `draftOnHarness`). */
function movedDraft(harness: CodingToolId, from: Partial<AgentDraft>): AgentDraft {
  const { agents, modelCatalogs, providers } = useAppStore.getState()
  const state = agents?.agents.find(({ id }) => id === harness)
  return draftOnHarness(harness, from, providers?.providers ?? [], state, modelCatalogs)
}

/**
 * The harness a new agent starts on: that of the default agent, else the first
 * installed; of those that can run the provider it is asked for on, if any can.
 */
function useFirstHarness(providerId: string | undefined): CodingToolId {
  const { installed } = useHarnesses()
  const agent = useAppStore(({ tools, providers }) => chatAgent(tools, providers))
  const provider = useAppStore((app) =>
    app.providers?.providers.find(({ id }) => id === providerId),
  )
  const harnesses = installed.map(({ id }) => id)
  if (agent !== null) harnesses.unshift(agent.harness)
  const runs = harnesses.find((id) => provider === undefined || canRun(provider, id))
  return runs ?? harnesses[0] ?? 'claude'
}

/**
 * An agent, by its id, or a new one (`null`): the harness that runs it, the
 * model it starts with and its name; the rest under Advanced. What was picked
 * for a harness is there again as the user comes back to it.
 */
export function AgentForm({
  id,
  providerId,
  onMade,
  nested,
}: {
  id: string | null
  /** The provider a new one is asked for on. */
  providerId?: string
  /** Told the id of a new one, once made. */
  onMade?: (id: string) => void
  nested: boolean
}) {
  const t = useMessages()
  const all = useAppStore((app) => app.providers) ?? NO_PROVIDERS
  const catalogs = useAppStore((app) => app.modelCatalogs)
  const makeAgent = useAppStore((app) => app.makeAgent)
  const changeAgent = useAppStore((app) => app.changeAgent)
  const deleteAgent = useAppStore((app) => app.deleteAgent)
  const updateProvider = useAppStore((app) => app.updateProvider)
  // As it was when the form opened: that is what changes, and is shown while the dialog closes.
  const [agent] = useState<Agent | null>(
    () => all.agents.find((candidate) => candidate.id === id) ?? null,
  )
  const firstHarness = useFirstHarness(providerId)
  const [harness, setHarness] = useState(agent?.harness ?? firstHarness)
  const [drafts, setDrafts] = useState<Partial<Record<CodingToolId, AgentDraft>>>(() => ({
    [harness]: agent === null ? movedDraft(harness, { providerId }) : draftOf(agent),
  }))
  const [name, setName] = useState(agent?.name ?? '')
  /** A model picked that the provider serves but does not list, which it does once this is saved. */
  const [unlisted, setUnlisted] = useState<ModelChoice | null>(null)
  const [saving, setSaving] = useState(false)
  const nameId = useId()
  // One it was signed in to no account for as they were last read may offer models now.
  useEffect(() => api.readAgentModels(harness), [harness])

  const draft = drafts[harness]!
  const state = useHarnessState(harness)
  const found = useProvider(draft.providerId)
  const provider = found !== undefined && canRun(found, harness) ? found : undefined
  // One without a model shows the one it runs, and names none until its model or provider changes.
  const shown = shownDraft(draft, provider, state, catalogs)
  const change = (next: AgentDraft) =>
    setDrafts({ ...drafts, [harness]: { ...draft, ...draftChange(shown, next) } })
  const lists =
    unlisted !== null && unlisted.provider.id === shown.providerId && unlisted.model === shown.model
  const note = lists ? null : startNote(shown, provider, state, catalogs)
  /** The name it has without one of its own; a new one is made after all others. */
  const { id: ownId, createdAt } = agent ?? { id: '', createdAt: Number.POSITIVE_INFINITY }
  const own = agentName({ ...shown, name: null, id: ownId, createdAt }, all)
  const given = typedName(name, own)
  const changes = agent === null ? {} : draftChange(draftOf(agent), { ...draft, name: given })
  const changed = agent === null || lists || Object.keys(changes).length > 0

  const pickModel = ({ provider: source, model, listed }: ModelChoice) => {
    const moved =
      source.id === shown.providerId
        ? shown
        : {
            ...draftOnProvider(shown, source, state, catalogs, provider),
            effort: shown.effort,
          }
    change(
      model === null
        ? { ...moved, model, effort: null }
        : draftWithModel(moved, model, source, state, catalogs),
    )
    setUnlisted(listed ? null : { provider: source, model, listed })
  }

  const failed = (title: string, description: string) => {
    setSaving(false)
    toast.error(title, { description })
  }
  const save = async () => {
    setSaving(true)
    if (lists && unlisted.model !== null) {
      const { id: sourceId, models } = unlisted.provider
      const result = await updateProvider(sourceId, { models: [...models, unlisted.model] })
      if (!result.ok) return failed(t.settings.providers.couldNotSave, result.message)
    }
    if (agent === null) {
      const { model, effort, extraArgs, modelMap } = shown
      const made = { harness, model, effort, extraArgs, modelMap, name: given }
      const result = await makeAgent({ ...made, providerId: shown.providerId })
      if (!result.ok) return failed(t.settings.agent.couldNotMake, result.message)
      onMade?.(result.agent.id)
    } else {
      changeAgent(agent.id, changes)
    }
    leaveForms()
  }

  return (
    <FormPage
      mark={agent !== null && <ToolIcon toolId={harness} className="size-4 shrink-0" />}
      title={agent === null ? t.settings.agents.new : (given ?? own)}
      nested={nested}
      remove={
        agent !== null && (
          <FormDelete
            title={t.settings.agent.deleteTitle(agentName(agent, all))}
            description={t.settings.agent.deleteNote}
            onDelete={() => deleteAgent(agent.id)}
          />
        )
      }
      submit={{
        label: agent === null ? t.settings.agent.create : t.common.save,
        ready: changed && note !== 'provider' && !saving,
        onSubmit: () => void save(),
      }}
      testId="agent-form"
    >
      <div className="flex flex-col gap-4">
        <Field label={t.settings.agent.harness}>
          <HarnessField
            value={harness}
            onChange={(next) => {
              setDrafts({ ...drafts, [next]: drafts[next] ?? movedDraft(next, shown) })
              setHarness(next)
            }}
          />
        </Field>
        <Field label={t.settings.agent.model}>
          <ModelField
            picked={shown}
            note={note}
            onPick={pickModel}
            onEffort={(effort) => change({ ...shown, effort })}
            onAddProvider={() =>
              openFormOver({
                kind: 'provider-presets',
                harness,
                onAdded: (added) =>
                  change(draftOnProvider(shown, added, state, catalogs, provider)),
              })
            }
          />
        </Field>
        <Field label={t.common.name} htmlFor={nameId}>
          <Input
            id={nameId}
            value={name}
            placeholder={own}
            onChange={(event) => setName(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            data-testid="agent-name"
          />
        </Field>
        <Advanced
          draft={shown}
          command={agent === null ? shown : draft}
          provider={provider}
          onChange={change}
        />
      </div>
    </FormPage>
  )
}

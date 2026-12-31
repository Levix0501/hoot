import { ArrowDown01Icon, SearchIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useMemo, useState, type KeyboardEvent } from 'react'
import { defaultEffortOf, effortsOf, impliedModel } from '../../../shared/agent-models'
import {
  bareModel,
  canRun,
  findProvider,
  OWN_PROVIDER_IDS,
  providerMark,
  type Agent,
  type Provider,
} from '../../../shared/providers'
import { searchable } from '../../../shared/search'
import { getTool, type CodingToolId } from '../../../shared/tools'
import { useAgentChoices, useProjectAgentChoices } from '../../lib/agent-choices'
import { claudeModelName } from '../../lib/info-bar'
import { useMessages } from '../../lib/messages'
import { useHarnessState, useModelSources, type ModelSource } from '../../lib/model-sources'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { MarkedAgentIcon, ProviderMarkIcon } from '../provider-icon'
import { ToolIcon } from '../tool-icon'
import { Popover, PopoverTrigger } from '../ui/popover'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { CONTROL, KEEPS_KEYBOARD, OverBox, useOverBox } from './message-dock'

/** A chosen agent, provider, model and effort level. */
export interface PickedModel {
  agentId: string | null
  harness: CodingToolId
  providerId: string
  model: string | null
  effort: string | null
}

/** Whether a model from `providerId` can continue an already-running conversation on `harness`. */
export function continuesConversation(
  harness: CodingToolId,
  sessionProviderId: string,
  candidateProviderId: string,
): boolean {
  if (harness === 'opencode' || harness === 'pi') return true
  if (harness === 'deepseek') {
    return (
      candidateProviderId === sessionProviderId || candidateProviderId === OWN_PROVIDER_IDS.deepseek
    )
  }
  return candidateProviderId === sessionProviderId
}

/** Formats a model id for display in the button or list. */
export function displayModelName(
  harness: CodingToolId,
  model: string | null,
  fallback: string,
): string {
  if (model === null || model === '') return fallback
  if (harness === 'claude') return claudeModelName(model)
  return model
}

/** Whether a listed option represents the currently active model (handling Claude role aliases). */
function matchesModel(
  harness: CodingToolId,
  optionValue: string,
  currentModel: string | null,
  allOptionValues: readonly string[],
): boolean {
  if (currentModel === null) return false
  if (optionValue === currentModel) return true
  const bareCurrent = bareModel(currentModel).toLowerCase()
  const bareOption = bareModel(optionValue).toLowerCase()
  if (bareOption === bareCurrent) return true
  if (
    harness === 'claude' &&
    !allOptionValues.some((v) => bareModel(v).toLowerCase() === bareCurrent)
  ) {
    const alias = /^claude-(fable|opus|sonnet|haiku)-/.exec(bareCurrent)?.[1]
    if (alias !== undefined && bareOption === alias) return true
  }
  return false
}

const ROW =
  'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm outline-none'

interface ListedAgent {
  id: string
  harness: CodingToolId
  name: string
  mark: ReturnType<typeof providerMark> | null
  agent: Agent | null
  isCurrent: boolean
}

interface SourceEntry {
  provider: Provider
  goesOn: boolean
  items: { value: string | null; label: string }[]
}

function sourcesWithMatches(
  sources: readonly ModelSource[],
  query: string,
  currentProviderId: string,
  currentModel: string | null,
  defaultLabel: string,
  canContinue: (providerId: string) => boolean,
): SourceEntry[] {
  const wanted = searchable(query.trim())
  const has = (text: string) => wanted === '' || searchable(text).includes(wanted)
  return sources
    .map((source): SourceEntry => {
      const { provider, models, more, note } = source
      const all = has(provider.name)
      const items: { value: string | null; label: string }[] = [
        ...models
          .filter(({ value, label }) => all || has(value) || has(label))
          .map(({ value, label }) => ({ value, label })),
        ...more
          .filter((id) =>
            wanted === ''
              ? provider.id === currentProviderId && id === currentModel
              : all || has(id),
          )
          .map((id) => ({ value: id, label: id })),
      ]
      if (models.length === 0 && note === null && (all || has(defaultLabel))) {
        items.unshift({ value: null, label: defaultLabel })
      }
      return { provider, goesOn: canContinue(provider.id), items }
    })
    .filter(({ items }) => items.length > 0)
}

/**
 * The two-column agent and model picker inside the composer's OverBox:
 * agents on the left (current first, others under "New chat" in running sessions),
 * models grouped by provider on the right with search, and effort tabs at the foot.
 */
function PickerBody({
  fresh,
  projectRoot,
  current,
  session,
  onPickModel,
  onPickEffort,
  onClose,
}: {
  fresh: boolean
  projectRoot: string | null
  current: PickedModel
  /** The running session's baseline, used to mark what starts a new conversation; `null` when `fresh`. */
  session: { agentId: string | null; harness: CodingToolId; providerId: string } | null
  onPickModel: (next: PickedModel, startsAnew: boolean) => void
  onPickEffort: (effort: string) => void
  onClose: () => void
}) {
  const t = useMessages()
  const ownChoices = useAgentChoices()
  const projectChoices = useProjectAgentChoices(projectRoot ?? '')
  const choices = projectRoot === null ? ownChoices : projectChoices
  const providersState = useAppStore((state) => state.providers)
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const agentsState = useAppStore((state) => state.agents)

  const agents = useMemo((): ListedAgent[] => {
    const raw = choices ?? []
    const rows: ListedAgent[] = raw.map((choice) => {
      const full = providersState?.agents.find((a) => a.id === choice.id) ?? null
      return {
        id: choice.id,
        harness: choice.harness,
        name: choice.name,
        mark: choice.mark,
        agent: full,
        isCurrent:
          session !== null &&
          (session.agentId !== null
            ? choice.id === session.agentId
            : choice.harness === session.harness),
      }
    })
    if (session === null) return rows
    const matchIndex = rows.findIndex((row) => row.isCurrent)
    if (matchIndex > 0) {
      const [top] = rows.splice(matchIndex, 1)
      rows.unshift(top!)
    } else if (matchIndex === -1) {
      const provider = findProvider(providersState?.providers ?? [], session.providerId)
      rows.unshift({
        id: session.agentId ?? `session:${session.harness}`,
        harness: session.harness,
        name: getTool(session.harness).label,
        mark: provider === undefined || provider.own !== null ? null : providerMark(provider),
        agent: null,
        isCurrent: true,
      })
    }
    return rows
  }, [choices, providersState, session])

  const initialAgentId =
    agents.find((a) => a.id === current.agentId)?.id ??
    agents.find((a) => a.isCurrent)?.id ??
    agents[0]?.id ??
    null
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(initialAgentId)
  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null
  const harness = selectedAgent?.harness ?? current.harness
  const harnessState = useHarnessState(harness)
  const sources = useModelSources(harness)

  const [query, setQuery] = useState('')
  const [litKey, setLitKey] = useState<string | null>(null)

  const isCurrentRow = session !== null && selectedAgent?.isCurrent === true
  const canContinue = (providerId: string) =>
    fresh ||
    (isCurrentRow &&
      session !== null &&
      continuesConversation(session.harness, session.providerId, providerId))

  const groups = useMemo(
    () =>
      sourcesWithMatches(
        sources,
        query,
        current.providerId,
        current.model,
        t.settings.agents.default,
        canContinue,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sources,
      query,
      current.providerId,
      current.model,
      t.settings.agents.default,
      fresh,
      isCurrentRow,
      session,
    ],
  )

  const flat = useMemo(
    () =>
      groups.flatMap((group) =>
        group.items.map((item) => ({
          key: `${group.provider.id}\0${item.value ?? ''}`,
          provider: group.provider,
          value: item.value,
          label: item.label,
          goesOn: group.goesOn,
        })),
      ),
    [groups],
  )

  const allValuesByProvider = useMemo(
    () =>
      new Map(
        groups.map((g) => [
          g.provider.id,
          g.items.map((item) => item.value).filter((v): v is string => v !== null),
        ]),
      ),
    [groups],
  )

  const isSelectedItem = (providerId: string, value: string | null) => {
    if (harness !== current.harness || providerId !== current.providerId) return false
    if (value === null) return current.model === null
    return matchesModel(harness, value, current.model, allValuesByProvider.get(providerId) ?? [])
  }

  const currentIndex = flat.findIndex((item) => isSelectedItem(item.provider.id, item.value))
  const litIndex = litKey === null ? -1 : flat.findIndex((item) => item.key === litKey)
  const activeIndex = litIndex !== -1 ? litIndex : Math.max(0, currentIndex)

  const pickAgent = (row: ListedAgent) => {
    setSelectedAgentId(row.id)
    setLitKey(null)
    if (!fresh) return
    const allProviders = providersState?.providers ?? []
    const provider =
      row.agent !== null ? findProvider(allProviders, row.agent.providerId) : undefined
    const targetProviderId =
      provider !== undefined && canRun(provider, row.harness)
        ? provider.id
        : OWN_PROVIDER_IDS[row.harness]
    const targetProvider = findProvider(allProviders, targetProviderId)
    const state = agentsState?.agents.find((a) => a.id === row.harness)
    const model = row.agent?.model ?? impliedModel(row.harness, targetProvider, state, catalogs)
    const effort =
      row.agent?.effort ?? defaultEffortOf(row.harness, model, targetProvider, state, catalogs)
    onPickModel(
      {
        agentId: row.agent?.id ?? row.id,
        harness: row.harness,
        providerId: targetProviderId,
        model,
        effort,
      },
      false,
    )
  }

  const pickItem = (entry: (typeof flat)[number]) => {
    const provider = entry.provider
    const efforts = effortsOf(harness, entry.value, provider, harnessState, catalogs)
    const keptEffort =
      current.effort !== null && efforts.includes(current.effort)
        ? current.effort
        : defaultEffortOf(harness, entry.value, provider, harnessState, catalogs)
    onPickModel(
      {
        agentId:
          selectedAgent?.agent?.id ??
          (isCurrentRow ? (session?.agentId ?? null) : (selectedAgent?.id ?? null)),
        harness,
        providerId: provider.id,
        model: entry.value,
        effort: keptEffort,
      },
      !entry.goesOn,
    )
    onClose()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step !== 0 && flat.length > 0) {
      const next = flat[(activeIndex + step + flat.length) % flat.length]!
      setLitKey(next.key)
      event.preventDefault()
    } else if (event.key === 'Enter' && flat[activeIndex] !== undefined) {
      pickItem(flat[activeIndex]!)
      event.preventDefault()
    }
  }

  const activeProvider = findProvider(providersState?.providers ?? [], current.providerId)
  const activeHarnessState = useHarnessState(current.harness)
  const efforts = useMemo(
    () => effortsOf(current.harness, current.model, activeProvider, activeHarnessState, catalogs),
    [current.harness, current.model, activeProvider, activeHarnessState, catalogs],
  )
  const activeEffort =
    current.effort !== null && efforts.includes(current.effort)
      ? current.effort
      : (defaultEffortOf(
          current.harness,
          current.model,
          activeProvider,
          activeHarnessState,
          catalogs,
        ) ??
        efforts[0] ??
        '')

  const showDivider = !fresh && agents.length > 1 && agents[0]?.isCurrent === true
  const hasAnew = !fresh && isCurrentRow

  return (
    <div className="flex min-h-0 flex-1" data-testid="chat-model-picker">
      <div className="flex w-44 shrink-0 flex-col overflow-y-auto border-r p-1">
        {agents.map((row, index) => (
          <div key={row.id}>
            {showDivider && index === 1 && (
              <div className="flex h-7 items-end px-2.5 pb-1 text-xs text-muted-foreground">
                {t.chatView.newConversation}
              </div>
            )}
            <button
              type="button"
              aria-pressed={row.id === selectedAgent?.id}
              className={cn(
                ROW,
                'hover:bg-accent focus-visible:bg-accent',
                row.id === selectedAgent?.id && 'bg-accent',
              )}
              onClick={() => pickAgent(row)}
              data-testid={`picker-agent-${row.id}`}
              {...KEEPS_KEYBOARD}
            >
              <MarkedAgentIcon harness={row.harness} mark={row.mark} className="size-4 shrink-0" />
              <span className="truncate">{row.name}</span>
            </button>
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <label className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
          <Icon icon={SearchIcon} className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLitKey(null)
            }}
            onKeyDown={onKeyDown}
            placeholder={t.settings.providers.searchModels}
            aria-label={t.settings.providers.searchModels}
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {groups.map(({ provider, goesOn, items }) => {
            const mark = provider.own === null ? providerMark(provider) : null
            return (
              <div key={provider.id} role="group" aria-label={provider.name} className="pb-1">
                <div className="flex h-7 items-center gap-2 px-2.5 text-xs text-muted-foreground">
                  {mark !== null ? (
                    <ProviderMarkIcon mark={mark} className="size-3.5 shrink-0" />
                  ) : (
                    <ToolIcon toolId={harness} className="size-3.5 shrink-0" />
                  )}
                  <span className="min-w-0 truncate">{provider.name}</span>
                  {hasAnew && !goesOn && (
                    <span className="ml-auto shrink-0">{t.chatView.newConversation}</span>
                  )}
                </div>
                {items.map((item) => {
                  const key = `${provider.id}\0${item.value ?? ''}`
                  const selected = isSelectedItem(provider.id, item.value)
                  const isLit = flat[activeIndex]?.key === key
                  const entry = flat.find((f) => f.key === key)!
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={selected}
                      className={cn(ROW, 'pl-8', isLit && 'bg-accent')}
                      onMouseMove={() => setLitKey(key)}
                      onClick={() => pickItem(entry)}
                      {...KEEPS_KEYBOARD}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {selected && <Icon icon={Tick02Icon} className="size-4 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )
          })}
          {flat.length === 0 && (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {t.common.noMatches}
            </div>
          )}
        </div>
        {efforts.length > 0 && (
          <div className="flex shrink-0 items-center gap-3 border-t px-3 py-2">
            <span className="shrink-0 text-xs text-muted-foreground">
              {t.settings.agent.effort}
            </span>
            <Tabs
              value={activeEffort}
              onValueChange={(level) => onPickEffort(String(level))}
              className="min-w-0 flex-1"
            >
              <TabsList className="h-7! w-full">
                {efforts.map((level) => (
                  <TabsTrigger
                    key={level}
                    value={level}
                    className="px-1 text-xs font-normal transition-none"
                    {...KEEPS_KEYBOARD}
                  >
                    {level}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        )}
      </div>
    </div>
  )
}

/** The model button in the composer footer, with optional "New chat" badge and OverBox picker. */
export function ModelPicker({
  fresh = false,
  projectRoot = null,
  current,
  session = null,
  startsAnew = false,
  onPickModel,
  onPickEffort,
  className,
}: {
  fresh?: boolean
  projectRoot?: string | null
  current: PickedModel
  session?: { agentId: string | null; harness: CodingToolId; providerId: string } | null
  startsAnew?: boolean
  onPickModel: (next: PickedModel, startsAnew: boolean) => void
  onPickEffort: (effort: string) => void
  className?: string
}) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const [button, place] = useOverBox({ wide: true })
  const providers = useAppStore((state) => state.providers?.providers)
  const provider = useMemo(
    () => findProvider(providers ?? [], current.providerId),
    [providers, current.providerId],
  )
  const mark = provider !== undefined && provider.own === null ? providerMark(provider) : null
  const label = displayModelName(current.harness, current.model, getTool(current.harness).label)

  return (
    <>
      {!fresh && startsAnew && (
        <span
          className="mr-1 flex h-5 shrink-0 items-center rounded-full bg-foreground/8 px-2 text-xs"
          data-testid="chat-starts-anew"
        >
          {t.chatView.newConversation}
        </span>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              ref={button}
              type="button"
              className={cn(CONTROL, 'h-7 min-w-0 shrink rounded-full px-2.5', className)}
              data-testid="chat-model"
              {...KEEPS_KEYBOARD}
            />
          }
        >
          <MarkedAgentIcon
            harness={current.harness}
            mark={mark}
            className="size-4 shrink-0 text-foreground"
          />
          <span className="min-w-0 truncate text-foreground/90">{label}</span>
          {current.effort !== null && <span className="shrink-0">{current.effort}</span>}
          <Icon icon={ArrowDown01Icon} className="-mr-0.5 size-3.5 shrink-0 opacity-70" />
        </PopoverTrigger>
        <OverBox
          place={place}
          className="h-96 w-[31rem] overflow-hidden"
          data-testid="chat-model-menu"
        >
          <PickerBody
            fresh={fresh}
            projectRoot={projectRoot}
            current={current}
            session={session}
            onPickModel={onPickModel}
            onPickEffort={onPickEffort}
            onClose={() => setOpen(false)}
          />
        </OverBox>
      </Popover>
    </>
  )
}

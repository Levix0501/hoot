import {
  AlertCircleIcon,
  ArrowDown01Icon,
  PlusSignIcon,
  SearchIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from 'react'
import { FORMATS_OF, providerMark, type Provider } from '../../../shared/providers'
import { searchable } from '../../../shared/search'
import { defaultEffortOf, effortsOf, type AgentDraft } from '../../lib/agent-draft'
import { useMessages } from '../../lib/messages'
import {
  useHarnessState,
  useModelSources,
  useProvider,
  type ModelSource,
  type StartNote,
} from '../../lib/model-sources'
import { scrollToRow } from '../../lib/scroll-to-row'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { AgentTitleInline } from '../agent-title'
import { Icon } from '../icon'
import { ProviderMarkIcon } from '../provider-icon'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Spinner } from '../ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'

/** A model to pick of a provider. */
export interface ModelChoice {
  provider: Provider
  /** `null` for the harness's own default, all there is to pick while it names no models. */
  model: string | null
  /** Whether it is among those the user picked for the provider, which a search looks beyond. */
  listed: boolean
}

/** What of an agent the models are picked for: the one picked has a tick. */
type Picked = Pick<AgentDraft, 'harness' | 'providerId' | 'model' | 'effort'>

/**
 * What there is to pick of a source for what is typed: the models called so,
 * or all of a provider called so, and of those the provider serves besides,
 * the ones called so. While nothing is typed, the one picked of these too.
 */
function choicesOf(
  { provider, models, more, note }: ModelSource,
  picked: Picked,
  query: string,
  defaultLabel: string,
): ModelChoice[] {
  const wanted = searchable(query.trim())
  const found = (name: string) => searchable(name).includes(wanted)
  const all = found(provider.name)
  const isPicked = (model: string) => provider.id === picked.providerId && model === picked.model
  const choices: ModelChoice[] = [
    ...models
      .filter(({ value, label }) => all || found(value) || found(label))
      .map(({ value }) => ({ provider, model: value, listed: true })),
    ...more
      .filter((model) => (wanted === '' ? isPicked(model) : found(model)))
      .map((model) => ({ provider, model, listed: false })),
  ]
  if (models.length === 0 && note === null && (all || found(defaultLabel))) {
    choices.unshift({ provider, model: null, listed: true })
  }
  return choices
}

/** A line of the list, which the pointer chooses and a click takes. */
function Line({
  active,
  onPoint,
  className,
  ...props
}: ComponentProps<'div'> & {
  /** Whether it is the one that Enter takes. */
  active: boolean
  onPoint: () => void
}) {
  return (
    <div
      {...props}
      role="option"
      aria-selected={active}
      className={cn(
        'flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 select-none aria-selected:bg-accent aria-selected:text-accent-foreground',
        className,
      )}
      onPointerMove={onPoint}
    />
  )
}

/**
 * The models a harness can run, under what each comes from: its own account,
 * then the user's providers, and last, what adds one. The field over them,
 * which has the keyboard focus, finds models by their names or their
 * providers'. One line is chosen, at first the model picked, and once
 * something is typed, the first one found; the arrow keys and the pointer
 * choose another. Enter or a click takes it.
 */
function ModelList({
  picked,
  onPick,
  onAddProvider,
}: {
  picked: Picked
  onPick: (choice: ModelChoice) => void
  onAddProvider: () => void
}) {
  const t = useMessages()
  const sources = useModelSources(picked.harness)
  const [query, setQuery] = useState('')
  /** The line the arrow keys or the pointer chose, as in `lines`; `null` until then. */
  const [chosen, setChosen] = useState<number | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()

  const groups = sources
    .map((source) => ({
      ...source,
      choices: choicesOf(source, picked, query, t.settings.agents.default),
    }))
    .filter(({ choices }) => choices.length > 0 || query.trim() === '')
  const choices = groups.flatMap((group) => group.choices)
  /** What can be taken, `null` for adding a provider, which not every harness can run. */
  const lines = [...choices, ...(FORMATS_OF[picked.harness].length > 0 ? [null] : [])]
  const isPicked = ({ provider, model }: ModelChoice) =>
    provider.id === picked.providerId && model === picked.model
  const first = query.trim() === '' ? Math.max(choices.findIndex(isPicked), 0) : 0
  const active = Math.min(chosen ?? first, lines.length - 1)
  const idOf = (line: number) => `${id}-${line}`

  const scrollTo = (line: number) => {
    const row = document.getElementById(idOf(line))
    if (list.current === null || row === null) return
    // The first one with what it comes from.
    if (line === 0) list.current.scrollTop = 0
    else scrollToRow(list.current, row)
  }

  // As it opens, before it is drawn.
  const open = useRef(() => {
    field.current?.focus({ preventScroll: true })
    scrollTo(active)
  })
  useLayoutEffect(() => open.current(), [open])

  const take = (line: ModelChoice | null) => {
    if (line === null) onAddProvider()
    else onPick(line)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || lines.length === 0) return
    if (event.key === 'Enter') {
      event.preventDefault()
      take(lines[active]!)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowDown' ? 1 : lines.length - 1)) % lines.length
    setChosen(next)
    scrollTo(next)
  }

  const lineProps = (line: number) => ({
    id: idOf(line),
    active: line === active,
    onPoint: () => setChosen(line),
    onClick: () => take(lines[line]!),
  })

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <Icon icon={SearchIcon} className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={field}
          value={query}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-label={t.settings.providers.searchModels}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={active === -1 ? undefined : idOf(active)}
          placeholder={t.settings.providers.searchModels}
          className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setQuery(event.target.value)
            setChosen(null)
            if (list.current !== null) list.current.scrollTop = 0
          }}
          onKeyDown={onKeyDown}
          data-testid="model-search"
        />
      </div>
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={t.settings.agent.model}
        className="flex max-h-68 min-h-0 flex-col overflow-y-auto overscroll-contain px-1 fade-y-2/popover before:-mb-1 after:-mt-1"
        // The keyboard focus stays in the field.
        onMouseDown={(event) => event.preventDefault()}
      >
        {groups.map(({ provider, note, choices: own }) => (
          <div key={provider.id} role="group" aria-label={provider.name} className="pb-1">
            <div className="flex h-7 items-center gap-2 px-2 text-xs font-medium text-muted-foreground">
              <ProviderMarkIcon mark={providerMark(provider)} className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate" data-user-text="">
                {provider.name}
              </span>
              {note === 'reading' && <Spinner className="size-3.5" />}
              {note === 'signed-out' && (
                <span className="shrink-0 font-normal">{t.settings.agent.notSignedIn}</span>
              )}
            </div>
            {own.map((choice) => (
              <Line
                key={choice.model}
                {...lineProps(choices.indexOf(choice))}
                aria-current={isPicked(choice) || undefined}
                data-testid={`model-${provider.id}-${choice.model ?? 'default'}`}
              >
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate pl-5.5',
                    choice.model !== null && 'font-mono text-[0.92em]',
                    !choice.listed && 'text-muted-foreground',
                  )}
                >
                  {choice.model ?? t.settings.agents.default}
                </span>
                {isPicked(choice) ? (
                  <Icon icon={Tick02Icon} className="size-4 shrink-0" />
                ) : (
                  !choice.listed && (
                    <Icon icon={PlusSignIcon} className="size-3.5 shrink-0 text-muted-foreground" />
                  )
                )}
              </Line>
            ))}
          </div>
        ))}
        {groups.length === 0 && (
          <p className="flex h-8 shrink-0 items-center px-2 text-muted-foreground">
            {t.common.noMatches}
          </p>
        )}
        {lines.length > choices.length && (
          <Line
            {...lineProps(choices.length)}
            className="text-muted-foreground"
            data-testid="model-add-provider"
          >
            <Icon icon={PlusSignIcon} className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t.settings.agent.addProvider}</span>
          </Line>
        )}
      </div>
    </>
  )
}

/**
 * The effort levels the model picked takes, lowest first, the one its sessions
 * start at while none is picked shown as picked. Picking that one picks none,
 * so that the level follows the model's when the model changes.
 */
function EffortField({
  picked,
  onChange,
}: {
  picked: Picked
  onChange: (effort: string | null) => void
}) {
  const t = useMessages()
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const provider = useProvider(picked.providerId)
  const state = useHarnessState(picked.harness)
  const { harness, model, effort } = picked
  const levels = effortsOf(harness, model, provider, state, catalogs)
  const own = defaultEffortOf(harness, model, provider, state, catalogs)
  if (levels.length === 0) return null
  return (
    <div className="flex shrink-0 items-center gap-3 border-t py-2 pr-2 pl-3">
      <span className="shrink-0 text-xs text-muted-foreground">{t.settings.agent.effort}</span>
      <Tabs
        value={effort ?? own}
        onValueChange={(level) => onChange(level === own ? null : String(level))}
        className="min-w-0 flex-1"
      >
        <TabsList className="h-7! w-full" aria-label={t.settings.agent.effort}>
          {levels.map((level) => (
            <TabsTrigger
              key={level}
              value={level}
              className="min-w-0 px-1 text-xs font-normal"
              data-testid={`effort-${level}`}
            >
              {level}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  )
}

/** What is picked, as the field shows it: its provider by its mark, the model and the level. */
function PickedModel({ picked, note }: { picked: Picked; note: StartNote | null }) {
  const t = useMessages()
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const provider = useProvider(picked.providerId)
  const state = useHarnessState(picked.harness)
  if (provider === undefined || note === 'provider') return <PickAgain />
  const { harness, model, effort } = picked
  return (
    <>
      <ProviderMarkIcon mark={providerMark(provider)} className="size-4 shrink-0" />
      {note === 'signed-out' ? (
        <span className="truncate">{t.settings.agent.notSignedIn}</span>
      ) : note === 'reading' ? (
        <Spinner className="size-3.5 text-muted-foreground" />
      ) : (
        <span
          className={cn(
            'flex min-w-0 items-center gap-1.5',
            note === 'model' && 'text-destructive',
          )}
        >
          {note === 'model' && <Icon icon={AlertCircleIcon} className="size-3.5 shrink-0" />}
          <AgentTitleInline
            model={model}
            effort={effort ?? defaultEffortOf(harness, model, provider, state, catalogs)}
            fallback={t.settings.agents.default}
          />
        </span>
      )}
    </>
  )
}

/** In place of a model, where the provider it was of is gone, or cannot run the harness. */
export function PickAgain() {
  const t = useMessages()
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-destructive">
      <Icon icon={AlertCircleIcon} className="size-3.5 shrink-0" />
      <span className="truncate">{t.settings.agent.pickAgain}</span>
    </span>
  )
}

/**
 * The model an agent starts with, and its effort level, on a field that opens
 * the list of all its harness can run (see `ModelList`), with the levels at
 * its foot.
 */
export function ModelField({
  picked,
  note,
  onPick,
  onEffort,
  onAddProvider,
}: {
  picked: Picked
  note: StartNote | null
  onPick: (choice: ModelChoice) => void
  onEffort: (effort: string | null) => void
  onAddProvider: () => void
}) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-input bg-transparent pr-2 pl-2.5 text-sm outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
        data-testid="agent-model"
      >
        <span className="sr-only">{t.settings.agent.model}</span>
        <PickedModel picked={picked} note={note} />
        <Icon icon={ArrowDown01Icon} className="ml-auto size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--available-height) w-(--anchor-width) gap-0 overflow-hidden p-0"
        initialFocus={false}
        finalFocus={focusAfterOverlay}
        aria-label={t.settings.agent.model}
        data-testid="model-list"
      >
        <ModelList
          picked={picked}
          onPick={(choice) => {
            onPick(choice)
            setOpen(false)
          }}
          onAddProvider={() => {
            setOpen(false)
            onAddProvider()
          }}
        />
        <EffortField picked={picked} onChange={onEffort} />
      </PopoverContent>
    </Popover>
  )
}

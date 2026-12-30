import { PlusSignIcon, SearchIcon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { presetHarnesses, PROVIDER_PRESETS, type ProviderPreset } from '../../../shared/providers'
import { toolStatus } from '../../../shared/tool-status'
import { CODING_TOOL_IDS, getTool, type CodingToolId } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import { customMatches, presetMatches } from '../../lib/provider-draft'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { ProviderMarkIcon } from '../provider-icon'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'

/** The harnesses installed, as the last detection found them. */
export function useInstalled(): CodingToolId[] {
  const tools = useAppStore((state) => state.tools)
  return CODING_TOOL_IDS.filter((id) => toolStatus(tools, getTool(id)) === 'available')
}

/** What a search finds of the providers there are to add. */
interface CatalogSearch {
  query: string
  /** For an agent, its harness: only those it can run are found. */
  harness?: CodingToolId
  /** Told the preset picked; `null` for one of the user's own. */
  onPick: (presetId: string | null) => void
}

/** The presets found, makers of models first, then gateways, each by name; and whether one of the user's own is. */
function find({ query, harness }: Omit<CatalogSearch, 'onPick'>) {
  const presets = PROVIDER_PRESETS.filter(
    (preset) =>
      presetMatches(preset, query) &&
      (harness === undefined || presetHarnesses(preset).includes(harness)),
  )
  const groups = (['vendor', 'gateway'] as const)
    .map((id) => ({ id, presets: presets.filter((preset) => preset.group === id) }))
    .filter((group) => group.presets.length > 0)
  return { groups, custom: customMatches(query) }
}

/** The field that searches the providers there are to add, in which Enter picks the first found. */
export function ProviderSearch({
  query,
  harness,
  onPick,
  onQueryChange,
  autoFocus = false,
  className,
}: CatalogSearch & {
  onQueryChange: (query: string) => void
  autoFocus?: boolean
  className?: string
}) {
  const t = useMessages()
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <Icon icon={SearchIcon} />
      </InputGroupAddon>
      <InputGroupInput
        autoFocus={autoFocus}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (query.trim() === '') return
          const { groups, custom } = find({ query, harness })
          const first = groups[0]?.presets[0]
          if (first !== undefined || custom) onPick(first?.id ?? null)
        }}
        spellCheck={false}
        placeholder={t.settings.providers.searchShort}
        aria-label={t.settings.providers.search}
        data-testid="provider-search"
      />
    </InputGroup>
  )
}

/** A preset to pick, or one of the user's own; dimmed while no installed agent can run it. */
function ProviderTile({ preset, onPick }: { preset: ProviderPreset | null; onPick: () => void }) {
  const t = useMessages()
  const installed = useInstalled()
  const unusable =
    preset !== null && !presetHarnesses(preset).some((harness) => installed.includes(harness))
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        'flex h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 text-left text-sm outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
        unusable && 'text-muted-foreground',
      )}
      data-testid={`provider-preset-${preset?.id ?? 'custom'}`}
    >
      {preset === null ? (
        // As wide as the marks of the others.
        <Icon icon={PlusSignIcon} className="mx-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ProviderMarkIcon
          mark={preset.mark}
          className={cn('size-5 shrink-0', unusable && 'opacity-50')}
        />
      )}
      <span className="min-w-0 flex-1 truncate">
        {preset === null ? t.settings.providers.custom : preset.name}
      </span>
    </button>
  )
}

/** The providers there are to add, as tiles to pick one: makers of models, gateways, then one of the user's own. */
export function ProviderTiles({ onPick, ...search }: CatalogSearch) {
  const t = useMessages()
  const { groups, custom } = find(search)
  // On the page, a third column where there is room for it.
  const grid = 'grid grid-cols-2 gap-2 @lg/page:grid-cols-3'
  return (
    <div className="flex flex-col gap-4">
      {groups.map(({ id, presets }) => (
        <div key={id} className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">
            {t.settings.providers.groups[id]}
          </h3>
          <div className={grid}>
            {presets.map((preset) => (
              <ProviderTile key={preset.id} preset={preset} onPick={() => onPick(preset.id)} />
            ))}
          </div>
        </div>
      ))}
      {custom && (
        <div className={grid}>
          <ProviderTile preset={null} onPick={() => onPick(null)} />
        </div>
      )}
      {groups.length === 0 && !custom && (
        <p className="py-6 text-center text-sm text-muted-foreground">{t.common.noMatches}</p>
      )}
    </div>
  )
}

import { SearchIcon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { presetById, providerMark, type Provider } from '../../../shared/providers'
import type { CodingToolId } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import {
  canAdd,
  customMatches,
  draftOf,
  newProviderName,
  newProviderOf,
  type FormDraft,
} from '../../lib/provider-draft'
import { toast } from '../../lib/toast'
import { useAppStore } from '../../store/app-store'
import { leaveForms, openFormOver } from '../../store/form-store'
import { Icon } from '../icon'
import { ProviderMarkIcon } from '../provider-icon'
import { Input } from '../ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'
import { FormPage } from './form-page'
import { PresetTile, sectionsOf } from './provider-catalog'
import { Field, ProviderFields } from './provider-fields'

/**
 * The providers there are to add that a harness can run: a search over their
 * tiles, one of the user's own last. One picked, or the first found with
 * Enter, opens its form (see `NewProviderForm`).
 */
export function ProviderPresets({
  harness,
  onAdded,
  nested,
}: {
  harness: CodingToolId
  onAdded: (provider: Provider) => void
  nested: boolean
}) {
  const t = useMessages()
  const [query, setQuery] = useState('')
  const sections = sectionsOf(query, harness)
  const custom = customMatches(query)
  const pick = (presetId: string | null) =>
    openFormOver({ kind: 'new-provider', presetId, onAdded })
  return (
    <FormPage
      title={t.settings.providers.addProvider}
      nested={nested}
      bodyClassName="h-112"
      testId="provider-presets"
    >
      <div className="sticky top-0 z-3 -mx-1 bg-popover px-1 pb-3">
        <InputGroup>
          <InputGroupAddon>
            <Icon icon={SearchIcon} />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              const first = sections[0]?.presets[0]
              if (first !== undefined) pick(first.id)
              else if (custom) pick(null)
            }}
            spellCheck={false}
            placeholder={t.settings.providers.searchShort}
            aria-label={t.settings.providers.search}
            data-testid="provider-presets-search"
          />
        </InputGroup>
      </div>
      <div className="flex flex-col gap-4">
        {sections.map((section) => (
          <div key={section.id} className="flex flex-col gap-1.5">
            <div className="text-xs font-medium text-muted-foreground">
              {t.settings.providers.groups[section.id]}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {section.presets.map((preset) => (
                <PresetTile
                  key={preset.id}
                  preset={preset}
                  bordered
                  onPick={() => pick(preset.id)}
                />
              ))}
            </div>
          </div>
        ))}
        {custom && (
          <div className="grid grid-cols-2 gap-2">
            <PresetTile preset={null} bordered onPick={() => pick(null)} />
          </div>
        )}
        {sections.length === 0 && !custom && (
          <p className="py-6 text-center text-sm text-muted-foreground">{t.common.noMatches}</p>
        )}
      </div>
    </FormPage>
  )
}

/**
 * A provider to add: the fields of its preset, or those of one of the user's
 * own, which has a name of its own too. The one to fill first has the keyboard
 * focus. Once added, it goes back past the providers it was picked among.
 */
export function NewProviderForm({
  presetId,
  onAdded,
  nested,
}: {
  presetId: string | null
  onAdded: (provider: Provider) => void
  nested: boolean
}) {
  const t = useMessages()
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const providers = useAppStore((state) => state.providers?.providers) ?? []
  const addProvider = useAppStore((state) => state.addProvider)
  const preset = presetById(presetId) ?? null
  const [draft, setDraft] = useState<FormDraft>(() => draftOf(preset, catalogs))
  const [adding, setAdding] = useState(false)
  const add = async () => {
    setAdding(true)
    const result = await addProvider(newProviderOf(draft, preset, providers))
    setAdding(false)
    if (result.ok) {
      onAdded(result.provider)
      leaveForms(2)
    } else {
      toast.error(t.settings.providers.couldNotAdd, { description: result.message })
    }
  }
  return (
    <FormPage
      mark={
        <ProviderMarkIcon
          mark={providerMark({ presetId, own: null })}
          className="size-4 shrink-0"
        />
      }
      title={preset?.name ?? t.settings.providers.custom}
      nested={nested}
      submit={{
        label: t.settings.providers.addProvider,
        ready: canAdd(draft, preset) && !adding,
        onSubmit: () => void add(),
      }}
      testId="new-provider-form"
    >
      <div className="flex flex-col gap-4">
        {preset === null && (
          <Field label={t.common.name} htmlFor="provider-name">
            <Input
              id="provider-name"
              value={draft.name}
              placeholder={newProviderName(draft, preset, providers)}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              spellCheck={false}
              data-testid="provider-name"
            />
          </Field>
        )}
        <ProviderFields preset={preset} draft={draft} onChange={setDraft} autoFocus />
      </div>
    </FormPage>
  )
}

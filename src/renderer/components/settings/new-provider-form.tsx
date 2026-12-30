import { useState } from 'react'
import { canRun, presetById, providerMark, type Provider } from '../../../shared/providers'
import type { CodingToolId } from '../../../shared/tools'
import { useHarnesses } from '../../lib/harnesses'
import { useMessages } from '../../lib/messages'
import {
  canAdd,
  draftOf,
  newProviderName,
  newProviderOf,
  type FormDraft,
} from '../../lib/provider-draft'
import { toast } from '../../lib/toast'
import { useAppStore } from '../../store/app-store'
import { leaveForms, openForm, openFormOver } from '../../store/form-store'
import { ProviderMarkIcon } from '../provider-icon'
import { FormPage } from './form-page'
import { ProviderSearch, ProviderTiles } from './provider-catalog'
import { ProviderFields } from './provider-fields'

/**
 * The providers there are to add that a harness can run: a search over their
 * tiles. One picked opens its form (see `NewProviderForm`).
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
  const search = {
    query,
    harness,
    onPick: (presetId: string | null) => openFormOver({ kind: 'new-provider', presetId, onAdded }),
  }
  return (
    <FormPage
      title={t.settings.providers.addProvider}
      nested={nested}
      bodyClassName="h-112"
      testId="provider-presets"
    >
      <div className="sticky top-0 z-3 -mx-1 bg-popover px-1 pb-3">
        <ProviderSearch {...search} onQueryChange={setQuery} autoFocus />
      </div>
      <ProviderTiles {...search} />
    </FormPage>
  )
}

/**
 * A provider to add: the fields of its preset, or those of one of the user's
 * own, which has a name of its own too. The one to fill first has the keyboard
 * focus. Once added, it goes back past the providers it was picked among to the
 * agent it is for; added by itself, it offers an agent on it.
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
  const { installed } = useHarnesses()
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
    if (!result.ok) {
      toast.error(t.settings.providers.couldNotAdd, { description: result.message })
      return
    }
    const { provider } = result
    onAdded(provider)
    leaveForms(2)
    if (nested) return
    const usable = installed.some(({ id }) => canRun(provider, id))
    toast.success(t.settings.providers.added(provider.name), {
      action: usable
        ? {
            label: t.settings.agents.new,
            onClick: () => openForm({ kind: 'agent', id: null, providerId: provider.id }),
          }
        : undefined,
    })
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
      <ProviderFields
        preset={preset}
        draft={draft}
        ownName={preset === null ? newProviderName(draft, preset, providers) : undefined}
        onChange={setDraft}
        autoFocus
      />
    </FormPage>
  )
}

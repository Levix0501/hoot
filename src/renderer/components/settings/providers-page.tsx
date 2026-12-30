import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState } from 'react'
import { canRun, hostOf, maskKey, providerMark, type Provider } from '../../../shared/providers'
import { getCodingTool } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { openForm } from '../../store/form-store'
import { Icon } from '../icon'
import { ProviderMarkIcon } from '../provider-icon'
import { ToolIcon } from '../tool-icon'
import { ProviderSearch, ProviderTiles, useInstalled } from './provider-catalog'
import { SettingsCard, SettingsColumn, SettingsSection } from './settings-column'

/** The models of a provider, or while it lists none, the host it is reached at. */
function modelsOrHost({ models, urls }: Provider): string {
  if (models.length > 0) return models.join(' · ')
  const address = urls.anthropic ?? urls.responses ?? ''
  return hostOf(address) ?? address
}

/**
 * A provider's row: its name over its models, the installed harnesses that can
 * run it, by their marks, and its key. A press opens it.
 */
function ProviderRow({ provider, isNew }: { provider: Provider; isNew: boolean }) {
  const installed = useInstalled()
  const harnesses = installed.filter((harness) => canRun(provider, harness))
  const row = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (isNew) row.current?.scrollIntoView({ block: 'nearest' })
  }, [isNew])
  return (
    <button
      ref={row}
      type="button"
      onClick={() => openForm({ kind: 'provider', id: provider.id })}
      className="flex min-h-15 cursor-pointer items-center gap-3 py-2.5 pr-3 pl-4 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-testid={`provider-${provider.id}`}
    >
      <ProviderMarkIcon mark={providerMark(provider)} className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5" data-user-text="">
        <span className="truncate text-sm font-medium">{provider.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">
          {modelsOrHost(provider)}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5" data-testid="provider-harnesses">
        {harnesses.map((harness) => (
          <span key={harness} className="flex">
            <ToolIcon toolId={harness} className="size-3.5" />
            <span className="sr-only">{getCodingTool(harness).label}</span>
          </span>
        ))}
      </span>
      <span className="w-22 shrink-0 text-right font-mono text-xs text-muted-foreground">
        {maskKey(provider.apiKey)}
      </span>
      <Icon icon={ArrowRight01Icon} className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * The settings' Providers page: the user's providers, then all there are to
 * add. The harnesses' own accounts are none of them: those are the harnesses'
 * to sign in to.
 */
export function ProvidersPage() {
  const t = useMessages()
  const providers = useAppStore((state) => state.providers?.providers) ?? []
  /** The provider added last, by its id. */
  const [added, setAdded] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const pick = (presetId: string | null) =>
    openForm({ kind: 'new-provider', presetId, onAdded: ({ id }) => setAdded(id) })
  return (
    <SettingsColumn title={t.settings.nav.providers} testId="providers-page">
      {providers.length > 0 && (
        <SettingsCard testId="providers-list">
          {providers.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} isNew={provider.id === added} />
          ))}
        </SettingsCard>
      )}
      <SettingsSection
        title={t.settings.providers.addTitle}
        action={
          <ProviderSearch
            query={query}
            onQueryChange={setQuery}
            onPick={pick}
            className="h-7 w-52"
          />
        }
        testId="provider-catalog"
      >
        <ProviderTiles query={query} onPick={pick} />
      </SettingsSection>
    </SettingsColumn>
  )
}

import { ArrowLeft01Icon, Delete02Icon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { messages } from '../../../shared/i18n/messages'
import { toast } from '../../lib/toast'
import {
  agentName,
  presetById,
  providerMark,
  type Provider,
  type ProviderMark,
  type ProviderPreset,
} from '../../../shared/providers'
import type { CodingToolId } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import {
  canAdd,
  canSave,
  draftOf,
  draftOfProvider,
  newProviderName,
  newProviderOf,
  providerChange,
  savableDraft,
  type FormDraft,
} from '../../lib/provider-draft'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { AgentIcon, ProviderMarkIcon } from '../provider-icon'
import { Button } from '../ui/button'
import { Sheet, SheetContent, SheetTitle } from '../ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { PresetPicker } from './provider-catalog'
import { Field, ProviderFields } from './provider-fields'
import { useSettingsPanelContainer } from './settings-frame'
import { SIDE_PANEL, TitleName } from './side-panel'

/** A provider panel's classes: wider than an agent's, for the addresses on one line each. */
const PROVIDER_PANEL = cn(
  SIDE_PANEL,
  'data-[side=right]:max-w-[30rem] data-[side=right]:sm:max-w-[30rem]',
)

/** The agents that run on a provider, each of which opens the Agents page. */
function UsedBy({ provider }: { provider: Provider }) {
  const t = useMessages()
  const providers = useAppStore((state) => state.providers)
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  const agents = (providers?.agents ?? []).filter((agent) => agent.providerId === provider.id)
  if (providers === null || agents.length === 0) return null
  return (
    <Field label={t.settings.nav.agents}>
      <div className="flex flex-wrap items-center gap-1">
        {agents.map((agent) => (
          <button
            key={agent.id}
            type="button"
            onClick={() => selectSection('agents')}
            className="inline-flex h-6 items-center gap-1.5 rounded-md bg-muted px-1.5 text-xs hover:bg-muted/70"
          >
            <AgentIcon toolId={agent.harness} providerId={agent.providerId} className="size-3.5" />
            {agentName(agent, providers)}
          </button>
        ))}
      </div>
    </Field>
  )
}

/** Delete, which a provider that agents run on cannot be. */
function DeleteProviderButton({
  provider,
  onDeleted,
}: {
  provider: Provider
  onDeleted: () => void
}) {
  const t = useMessages()
  const used = useAppStore(
    (state) => (state.providers?.agents ?? []).filter((a) => a.providerId === provider.id).length,
  )
  const removeProvider = useAppStore((state) => state.removeProvider)
  const blocked = used > 0 ? t.settings.providers.inUse(used) : null
  const button = (
    <Button
      variant="ghost"
      size="sm"
      className="text-destructive hover:text-destructive"
      disabled={blocked !== null}
      onClick={() =>
        void removeProvider(provider.id).then((result) => {
          if (result.ok) onDeleted()
          else {
            toast.error(messages().settings.providers.couldNotDelete, {
              description: result.message,
            })
          }
        })
      }
      data-testid="provider-delete"
    >
      <Icon icon={Delete02Icon} />
      {t.common.delete}
    </Button>
  )
  if (blocked === null) return button
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
      <TooltipContent>{blocked}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The panel's header: Back, where there is somewhere to go back to, the
 * provider's mark, then its name and what else is said of it.
 */
function Header({
  mark,
  onBack,
  children,
}: {
  mark: ProviderMark
  onBack?: () => void
  children: ReactNode
}) {
  const t = useMessages()
  return (
    <div className="flex h-13 shrink-0 items-center gap-3 border-b px-5">
      {onBack !== undefined && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="-mr-1 -ml-2"
          aria-label={t.settings.back}
          onClick={onBack}
          data-testid="add-provider-back"
        >
          <Icon icon={ArrowLeft01Icon} />
        </Button>
      )}
      <ProviderMarkIcon mark={mark} className="size-5 shrink-0" />
      {children}
    </div>
  )
}

/**
 * A provider of the user's in the panel, each change saved as it is made:
 * one typed as its field is left, or with Enter, and as the panel closes;
 * one picked at once. What would keep it from being saved, as a blank key,
 * is put back as it was instead (see `savableDraft`).
 */
function EditProvider({ provider, onClose }: { provider: Provider; onClose: () => void }) {
  const updateProvider = useAppStore((state) => state.updateProvider)
  const preset = presetById(provider.presetId) ?? null
  const [draft, setDraft] = useState<FormDraft>(() => draftOfProvider(provider))
  const commit = (current: FormDraft) => {
    // Nothing is saved of a provider deleted meanwhile.
    const providers = useAppStore.getState().providers?.providers ?? []
    if (!providers.some((candidate) => candidate.id === provider.id)) return
    const next = savableDraft(current, provider, preset)
    if (next !== current) setDraft(next)
    const change = providerChange(provider, next, preset)
    if (Object.keys(change).length === 0 || !canSave(next, preset)) return
    void updateProvider(provider.id, change).then((result) => {
      if (!result.ok) {
        toast.error(messages().settings.providers.couldNotSave, { description: result.message })
      }
    })
  }
  const latest = useRef<() => void>(() => {})
  useEffect(() => {
    latest.current = () => commit(draft)
  })
  useEffect(() => () => latest.current(), [])
  const change = (next: FormDraft) => {
    setDraft(next)
    if (next.planId !== draft.planId || next.models !== draft.models) commit(next)
  }
  return (
    <div
      className="flex h-full flex-col"
      // A field typed in is saved as it is left.
      onBlur={(event) => {
        if (event.target instanceof HTMLInputElement) commit(draft)
      }}
      data-testid={`provider-panel-${provider.id}`}
    >
      <Header mark={providerMark(provider)}>
        <SheetTitle render={<div className="flex min-w-0 flex-1" />}>
          <TitleName
            value={draft.name}
            own={provider.name}
            onChange={(name) => setDraft({ ...draft, name })}
            onRevert={
              draft.name === provider.name
                ? null
                : () => setDraft({ ...draft, name: provider.name })
            }
            testId="provider-panel-name"
          />
        </SheetTitle>
      </Header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pl-5 scrollbar-pr-5 fade-y-4/popover before:-mb-4 after:-mt-4">
        <ProviderFields
          preset={preset}
          draft={draft}
          onChange={change}
          onSubmit={() => commit(draft)}
        />
        <UsedBy provider={provider} />
      </div>
      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        <DeleteProviderButton provider={provider} onDeleted={onClose} />
      </div>
    </div>
  )
}

/**
 * A provider being added, in the panel: the fields of its preset, or of one
 * of the user's own, the one to fill first focused, under the name it gets
 * left blank, and Add provider.
 */
function NewProvider({
  preset,
  onBack,
  onAdded,
  onCancel,
}: {
  preset: ProviderPreset | null
  /** Goes back to the presets it was picked among, where it was picked in the panel. */
  onBack?: () => void
  onAdded: (provider: Provider) => void
  onCancel: () => void
}) {
  const t = useMessages()
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const providers = useAppStore((state) => state.providers?.providers)
  const addProvider = useAppStore((state) => state.addProvider)
  const [draft, setDraft] = useState<FormDraft>(() => draftOf(preset, catalogs))
  const [saving, setSaving] = useState(false)
  const ready = canAdd(draft, preset) && !saving
  const add = async () => {
    if (!ready) return
    setSaving(true)
    const result = await addProvider(newProviderOf(draft, preset, providers ?? []))
    setSaving(false)
    if (result.ok) onAdded(result.provider)
    else toast.error(t.settings.providers.couldNotAdd, { description: result.message })
  }
  return (
    <div
      className="flex h-full flex-col"
      data-testid={`new-provider-panel-${preset?.id ?? 'custom'}`}
    >
      <Header mark={providerMark({ presetId: preset?.id ?? null, own: null })} onBack={onBack}>
        <SheetTitle render={<div className="flex min-w-0 flex-1" />}>
          <TitleName
            value={draft.name}
            own={newProviderName(draft, preset, providers ?? [])}
            onChange={(name) => setDraft({ ...draft, name })}
            testId="new-provider-name"
          />
        </SheetTitle>
      </Header>
      <div className="min-h-0 flex-1 overflow-y-auto pl-5 scrollbar-pr-5 fade-y-4/popover">
        <ProviderFields
          preset={preset}
          draft={draft}
          onChange={setDraft}
          onSubmit={() => void add()}
          autoFocus
        />
      </div>
      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        <Button variant="outline" onClick={onCancel}>
          {t.common.cancel}
        </Button>
        <Button disabled={!ready} onClick={() => void add()} data-testid="add-provider-save">
          {t.settings.providers.addProvider}
        </Button>
      </div>
    </div>
  )
}

/**
 * What the Providers page's panel shows: a provider, by its id, or one being
 * added of a preset (`null` for one of the user's own).
 */
export type ProviderTarget = { id: string } | { presetId: string | null } | null

/**
 * The panel at the window's right on the Providers page: a provider of the
 * user's, each change saved as it is made, with Delete; or one being added,
 * which once added it shows as the user's. It closes with Esc or a click
 * beside it.
 */
export function ProviderPanel({
  target,
  onTargetChange,
}: {
  target: ProviderTarget
  onTargetChange: (target: ProviderTarget) => void
}) {
  // What it showed last, which it keeps showing as it closes.
  const [last, setLast] = useState(target)
  if (target !== null && target !== last) setLast(target)
  const shown = target ?? last
  const providers = useAppStore((state) => state.providers?.providers)
  const close = () => onTargetChange(null)
  const panelContainer = useSettingsPanelContainer()
  let content: ReactNode = null
  if (shown !== null && 'presetId' in shown) {
    content = (
      <NewProvider
        key={shown.presetId ?? ''}
        preset={presetById(shown.presetId) ?? null}
        onAdded={(provider) => onTargetChange({ id: provider.id })}
        onCancel={close}
      />
    )
  } else if (shown !== null) {
    const provider = providers?.find((candidate) => candidate.id === shown.id)
    if (provider !== undefined) {
      content = <EditProvider key={provider.id} provider={provider} onClose={close} />
    }
  }
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        initialFocus={false}
        container={panelContainer}
        className={PROVIDER_PANEL}
        data-testid="provider-panel"
      >
        {content}
      </SheetContent>
    </Sheet>
  )
}

/**
 * The panel over an agent's that adds a provider for it: the presets its
 * harness can run, then the form of the one picked, the provider added
 * going to the agent as the panel closes.
 */
export function AddProviderPanel({
  harness,
  open,
  onOpenChange,
  onAdded,
}: {
  harness: CodingToolId
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: (provider: Provider) => void
}) {
  // undefined: picking; null: one of the user's own; a preset: its form.
  const [picked, setPicked] = useState<ProviderPreset | null | undefined>(undefined)
  const panelContainer = useSettingsPanelContainer()
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      // Back on the presets for the next time, once it has closed.
      onOpenChangeComplete={(opened) => !opened && setPicked(undefined)}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        container={panelContainer}
        className={PROVIDER_PANEL}
        data-testid="add-provider-panel"
      >
        {picked === undefined ? (
          <PresetPicker harness={harness} onPick={setPicked} />
        ) : (
          <NewProvider
            key={picked?.id ?? ''}
            preset={picked}
            onBack={() => setPicked(undefined)}
            onAdded={(provider) => {
              onAdded(provider)
              onOpenChange(false)
            }}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

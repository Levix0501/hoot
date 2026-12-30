import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { agentName, presetById, providerMark, type Agent } from '../../../shared/providers'
import { useMessages } from '../../lib/messages'
import { useAgentStart } from '../../lib/model-sources'
import {
  canAdd,
  draftEdits,
  draftOfProvider,
  newProviderName,
  providerChange,
  type FormDraft,
} from '../../lib/provider-draft'
import { toast } from '../../lib/toast'
import { useAppStore } from '../../store/app-store'
import { leaveForms, openFormOver } from '../../store/form-store'
import { Icon } from '../icon'
import { ProviderMarkIcon } from '../provider-icon'
import { ToolIcon } from '../tool-icon'
import { FormDelete, FormPage } from './form-page'
import { Field, ProviderFields } from './provider-fields'

/** An agent on a provider: its name and its model. A press opens it. */
function AgentLine({ agent, name }: { agent: Agent; name: string }) {
  const { model } = useAgentStart(agent)
  return (
    <button
      type="button"
      onClick={() => openFormOver({ kind: 'agent', id: agent.id })}
      className="flex h-9 cursor-pointer items-center gap-2 px-2.5 text-left text-sm outline-none first:rounded-t-lg last:rounded-b-lg hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-testid={`provider-agent-${agent.id}`}
    >
      <ToolIcon toolId={agent.harness} className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate" data-user-text="">
        {name}
      </span>
      <span className="max-w-1/2 shrink-0 truncate font-mono text-xs text-muted-foreground">
        {model}
      </span>
      <Icon icon={ArrowRight01Icon} className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * A provider of the user's, by its id: its name and fields, and the agents on
 * it. Only what the user changes is kept here, and the rest shown as it is
 * now: an agent opened from here can add a model to it.
 */
export function ProviderForm({ id, nested }: { id: string; nested: boolean }) {
  const t = useMessages()
  const all = useAppStore((app) => app.providers)
  const updateProvider = useAppStore((app) => app.updateProvider)
  const removeProvider = useAppStore((app) => app.removeProvider)
  const [edits, setEdits] = useState<Partial<FormDraft>>({})
  const [saving, setSaving] = useState(false)
  const found = all?.providers.find((candidate) => candidate.id === id)
  // As it was last, while the dialog closes with it deleted.
  const [provider, setProvider] = useState(found)
  if (found !== undefined && found !== provider) setProvider(found)
  if (all === null || provider === undefined) return null

  const preset = presetById(provider.presetId) ?? null
  const draft = { ...draftOfProvider(provider), ...edits }
  /** The name it has without one of its own. */
  const own = newProviderName(
    draft,
    preset,
    all.providers.filter((candidate) => candidate.id !== id),
  )
  const name = draft.name.trim() || own
  const changes = providerChange(provider, { ...draft, name }, preset)
  const agents = all.agents.filter((agent) => agent.providerId === id)
  const { usedBy, couldNotSave, deleteTitle, deleteNote, deleteInUse } = t.settings.providers

  const save = async () => {
    setSaving(true)
    const result = await updateProvider(id, changes)
    setSaving(false)
    if (result.ok) leaveForms()
    else toast.error(couldNotSave, { description: result.message })
  }

  return (
    <FormPage
      mark={<ProviderMarkIcon mark={providerMark(provider)} className="size-4 shrink-0" />}
      title={name}
      nested={nested}
      remove={
        <FormDelete
          title={deleteTitle(provider.name)}
          description={agents.length > 0 ? deleteInUse(agents.length) : deleteNote}
          onDelete={() => removeProvider(id)}
        />
      }
      submit={{
        label: t.common.save,
        ready: Object.keys(changes).length > 0 && canAdd(draft, preset) && !saving,
        onSubmit: () => void save(),
      }}
      testId="provider-form"
    >
      <div className="flex flex-col gap-4">
        <ProviderFields
          preset={preset}
          draft={draft}
          ownName={own}
          onChange={(next) => setEdits({ ...edits, ...draftEdits(draft, next) })}
        />
        {agents.length > 0 && (
          <Field label={usedBy}>
            <div className="flex flex-col divide-y rounded-lg border" data-testid="provider-agents">
              {agents.map((agent) => (
                <AgentLine key={agent.id} agent={agent} name={agentName(agent, all)} />
              ))}
            </div>
          </Field>
        )}
      </div>
    </FormPage>
  )
}

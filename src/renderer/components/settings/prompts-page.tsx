import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { useState } from 'react'
import { promptEdited, type Prompt, type PromptId } from '../../../shared/builtins'
import { useMessages } from '../../lib/messages'
import { useBuiltins } from '../../store/builtins-store'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { PromptPanel } from './prompt-panel'
import { SettingsPageFrame } from './settings-frame'

/** A prompt's row: its name, and Edited where it has the user's own text. A click opens it in the panel. */
function PromptRow({
  prompt,
  selected,
  onOpen,
}: {
  prompt: Prompt
  /** Whether the panel shows it. */
  selected: boolean
  onOpen: () => void
}) {
  const t = useMessages()
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-sm outline-none hover:bg-muted/40 focus-visible:bg-muted/40',
        selected && 'bg-muted/60 hover:bg-muted/60',
      )}
      data-testid={`prompt-row-${prompt.id}`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate font-medium">{t.settings.builtins.names[prompt.id]}</span>
        {promptEdited(prompt) && <Badge variant="secondary">{t.settings.builtins.edited}</Badge>}
      </span>
      <Icon icon={ArrowRight01Icon} className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * The settings' Prompts page: what Hoot tells agents that do something for
 * it, each prompt opening in the panel, where the user edits it.
 */
export function PromptsPage() {
  const t = useMessages()
  const builtins = useBuiltins((state) => state.builtins)
  const [target, setTarget] = useState<PromptId | null>(null)
  return (
    <>
      <SettingsPageFrame title={t.settings.nav.prompts} testId="prompts-page">
        {builtins !== null && (
          <div className="flex flex-col divide-y overflow-hidden rounded-xl border">
            {builtins.prompts.map((prompt) => (
              <PromptRow
                key={prompt.id}
                prompt={prompt}
                selected={target === prompt.id}
                onOpen={() => setTarget(prompt.id)}
              />
            ))}
          </div>
        )}
      </SettingsPageFrame>
      <PromptPanel target={target} onClose={() => setTarget(null)} />
    </>
  )
}

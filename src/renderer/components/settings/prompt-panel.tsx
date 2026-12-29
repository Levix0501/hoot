import { cn } from 'cn'
import { useState } from 'react'
import {
  MAX_PROMPT_TEXT_LENGTH,
  tidyText,
  type Prompt,
  type PromptId,
} from '../../../shared/builtins'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { useBuiltins } from '../../store/builtins-store'
import { Button } from '../ui/button'
import { Sheet, SheetContent, SheetTitle } from '../ui/sheet'
import { Textarea } from '../ui/textarea'
import { useSettingsPanelContainer } from './settings-frame'
import { SIDE_PANEL } from './side-panel'
import { useDraft } from './use-draft'

/** The panel's content: the prompt's name, its text, and what puts Hoot's own back, where it differs. */
function PromptEditor({ prompt }: { prompt: Prompt }) {
  const t = useMessages()
  const setPrompt = useBuiltins((state) => state.setPrompt)
  const { text, setDraft, commit } = useDraft(prompt.text, (typed) => setPrompt(prompt.id, typed))
  const name = t.settings.builtins.names[prompt.id]
  return (
    <div className="flex h-full flex-col" data-testid={`prompt-panel-${prompt.id}`}>
      <div className="flex h-13 shrink-0 items-center border-b px-5">
        <SheetTitle className="truncate font-semibold">{name}</SheetTitle>
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
        <Textarea
          value={text}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          maxLength={MAX_PROMPT_TEXT_LENGTH}
          spellCheck={false}
          aria-label={name}
          className="field-sizing-fixed min-h-0 flex-1 resize-none font-mono text-xs/5 md:text-xs/5"
          data-testid="prompt-text"
        />
      </div>
      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        <Button
          variant="outline"
          size="sm"
          disabled={tidyText(text) === prompt.builtIn}
          onClick={() => {
            setPrompt(prompt.id, prompt.builtIn)
            toast.info(t.settings.builtins.restored, {
              action: { label: t.common.undo, onClick: () => setPrompt(prompt.id, text) },
            })
          }}
          data-testid="prompt-restore"
        >
          {t.settings.builtins.restore}
        </Button>
      </div>
    </div>
  )
}

/**
 * The panel at the window's right on the Prompts page, where the user writes
 * their own text in place of Hoot's, each change saved as it is made, and
 * goes back to Hoot's. It closes with Esc or a click beside it.
 */
export function PromptPanel({ target, onClose }: { target: PromptId | null; onClose: () => void }) {
  // What it showed last, which it keeps showing as it closes.
  const [last, setLast] = useState(target)
  if (target !== null && target !== last) setLast(target)
  const shown = target ?? last
  const prompt = useBuiltins((state) => state.builtins)?.prompts.find(({ id }) => id === shown)
  const panelContainer = useSettingsPanelContainer()
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        initialFocus={false}
        container={panelContainer}
        className={cn(
          SIDE_PANEL,
          'data-[side=right]:max-w-[40rem] data-[side=right]:sm:max-w-[40rem]',
        )}
        data-testid="prompt-panel"
      >
        {prompt && <PromptEditor key={prompt.id} prompt={prompt} />}
      </SheetContent>
    </Sheet>
  )
}

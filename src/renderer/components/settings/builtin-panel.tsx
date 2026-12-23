import { cn } from 'cn'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  MAX_PROMPT_TEXT_LENGTH,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_INSTRUCTIONS_LENGTH,
  sameSkillText,
  tidySkillText,
  tidyText,
  type Prompt,
  type PromptId,
  type Skill,
} from '../../../shared/builtins'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { useBuiltins } from '../../store/builtins-store'
import { Button } from '../ui/button'
import { Sheet, SheetContent, SheetTitle } from '../ui/sheet'
import { Textarea } from '../ui/textarea'
import { Field } from './provider-fields'
import { SIDE_PANEL } from './side-panel'

/** A field that takes the panel's height, and scrolls. */
const TALL_FIELD = 'field-sizing-fixed min-h-0 flex-1 resize-none font-mono text-xs/5 md:text-xs/5'

/**
 * What a prompt or a skill says, as the user edits it: what they typed is
 * saved as they leave its field, and as the panel closes.
 */
function useDraft<T>(saved: T, save: (text: T) => void) {
  /** What the user typed since it was last saved; `null` for nothing. */
  const [draft, setDraft] = useState<T | null>(null)
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    save(draft)
  }
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => () => latest.current(), [])
  return { text: draft ?? saved, setDraft, commit }
}

/** The panel's content: the name, the fields, and what puts Hoot's own text back, where it differs. */
function Editor({
  name,
  edited,
  onRestore,
  onUndo,
  children,
  testId,
}: {
  name: string
  /** Whether what the fields say is not Hoot's own text. */
  edited: boolean
  onRestore: () => void
  /** Puts back the text that `onRestore` replaced. */
  onUndo: () => void
  children: ReactNode
  testId: string
}) {
  const t = useMessages()
  return (
    <div className="flex h-full flex-col" data-testid={testId}>
      <div className="border-b px-5 pt-5 pb-4">
        <SheetTitle className="truncate leading-8 font-semibold">{name}</SheetTitle>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4">{children}</div>
      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        <Button
          variant="outline"
          size="sm"
          disabled={!edited}
          onClick={() => {
            onRestore()
            toast.info(t.settings.builtins.restored, {
              action: { label: t.common.undo, onClick: onUndo },
            })
          }}
          data-testid="builtin-restore"
        >
          {t.settings.builtins.restore}
        </Button>
      </div>
    </div>
  )
}

function PromptEditor({ prompt }: { prompt: Prompt }) {
  const t = useMessages()
  const setPrompt = useBuiltins((state) => state.setPrompt)
  const { text, setDraft, commit } = useDraft(prompt.text, (typed) => setPrompt(prompt.id, typed))
  const name = t.settings.builtins.names[prompt.id]
  return (
    <Editor
      name={name}
      edited={tidyText(text) !== prompt.builtIn}
      onRestore={() => setPrompt(prompt.id, prompt.builtIn)}
      onUndo={() => setPrompt(prompt.id, text)}
      testId={`prompt-panel-${prompt.id}`}
    >
      <Textarea
        value={text}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        maxLength={MAX_PROMPT_TEXT_LENGTH}
        spellCheck={false}
        aria-label={name}
        className={TALL_FIELD}
        data-testid="prompt-text"
      />
    </Editor>
  )
}

function SkillEditor({ skill }: { skill: Skill }) {
  const t = useMessages()
  const setSkill = useBuiltins((state) => state.setSkill)
  const { text, setDraft, commit } = useDraft(skill.text, (typed) => setSkill(skill.name, typed))
  const description = useId()
  const instructions = useId()
  return (
    <Editor
      name={skill.name}
      edited={!sameSkillText(tidySkillText(text), skill.builtIn)}
      onRestore={() => setSkill(skill.name, skill.builtIn)}
      onUndo={() => setSkill(skill.name, text)}
      testId={`skill-panel-${skill.name}`}
    >
      <Field label={t.settings.builtins.description} htmlFor={description}>
        <Textarea
          id={description}
          value={text.description}
          onChange={(event) => setDraft({ ...text, description: event.target.value })}
          onBlur={commit}
          maxLength={MAX_SKILL_DESCRIPTION_LENGTH}
          spellCheck={false}
          className="max-h-40 resize-none font-mono text-xs/5 md:text-xs/5"
          data-testid="skill-description"
        />
      </Field>
      <Field
        label={t.settings.builtins.instructions}
        htmlFor={instructions}
        className="min-h-0 flex-1"
      >
        <Textarea
          id={instructions}
          value={text.instructions}
          onChange={(event) => setDraft({ ...text, instructions: event.target.value })}
          onBlur={commit}
          maxLength={MAX_SKILL_INSTRUCTIONS_LENGTH}
          spellCheck={false}
          className={TALL_FIELD}
          data-testid="skill-instructions"
        />
      </Field>
    </Editor>
  )
}

/** What the panel shows: a prompt, by its id, or a skill, by its name. */
export type BuiltInTarget = { prompt: PromptId } | { skill: string } | null

/**
 * The panel at the window's right on the Prompts & Skills page, where the
 * user writes their own text in place of Hoot's, each change saved as it is
 * made, and goes back to Hoot's. It closes with Esc or a click beside it.
 */
export function BuiltInPanel({ target, onClose }: { target: BuiltInTarget; onClose: () => void }) {
  // What it showed last, which it keeps showing as it closes.
  const [last, setLast] = useState(target)
  if (target !== null && target !== last) setLast(target)
  const shown = target ?? last
  const builtins = useBuiltins((state) => state.builtins)
  let content: ReactNode = null
  if (shown !== null && 'prompt' in shown) {
    const prompt = builtins?.prompts.find((candidate) => candidate.id === shown.prompt)
    if (prompt !== undefined) content = <PromptEditor key={prompt.id} prompt={prompt} />
  } else if (shown !== null) {
    const skill = builtins?.skills.find((candidate) => candidate.name === shown.skill)
    if (skill !== undefined) content = <SkillEditor key={skill.name} skill={skill} />
  }
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        initialFocus={false}
        className={cn(SIDE_PANEL, 'data-[side=right]:sm:max-w-[40rem]')}
        data-testid="builtin-panel"
      >
        {content}
      </SheetContent>
    </Sheet>
  )
}

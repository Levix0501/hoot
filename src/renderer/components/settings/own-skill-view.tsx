import { useId } from 'react'
import {
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_INSTRUCTIONS_LENGTH,
  sameSkillText,
  tidySkillText,
  type Skill,
} from '../../../shared/builtins'
import type { SkillPlace } from '../../../shared/skills'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { useBuiltins } from '../../store/builtins-store'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { Field } from './provider-fields'
import { HootMark } from './skill-sources'
import {
  PlaceMark,
  PlaceName,
  SkillField,
  SkillFields,
  SkillMenu,
  SkillsPane,
  SkillTitle,
} from './skills-pane'
import { useDraft } from './use-draft'

/**
 * A skill Hoot gives the agents of its sessions, in every project: what it
 * says, for the user to edit, each change saved as it is made, and to go back
 * to Hoot's own text.
 */
export function OwnSkillView({
  place,
  skill,
  onRemove,
}: {
  place: SkillPlace
  skill: Skill
  onRemove: () => void
}) {
  const t = useMessages()
  const setSkill = useBuiltins((state) => state.setSkill)
  const { text, setDraft, commit } = useDraft(skill.text, (typed) => setSkill(skill.name, typed))
  const description = useId()
  const instructions = useId()
  return (
    <SkillsPane
      testId="own-skill-view"
      top={
        <>
          <SkillTitle>{skill.name}</SkillTitle>
          {!sameSkillText(tidySkillText(text), skill.builtIn) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSkill(skill.name, skill.builtIn)
                toast.info(t.settings.builtins.restored, {
                  action: { label: t.common.undo, onClick: () => setSkill(skill.name, text) },
                })
              }}
              data-testid="own-skill-restore"
            >
              {t.settings.builtins.restore}
            </Button>
          )}
          <SkillMenu name={skill.name} onRemove={onRemove} />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SkillFields>
          <SkillField label={t.settings.skills.scope} testId="skill-scope">
            <PlaceMark place={place} />
            <PlaceName place={place} />
          </SkillField>
          <SkillField label={t.settings.skills.source}>
            <HootMark className="size-4" />
            Hoot
          </SkillField>
        </SkillFields>
        <Field label={t.settings.builtins.description} htmlFor={description}>
          <Textarea
            id={description}
            value={text.description}
            onChange={(event) => setDraft({ ...text, description: event.target.value })}
            onBlur={commit}
            maxLength={MAX_SKILL_DESCRIPTION_LENGTH}
            spellCheck={false}
            className="resize-none font-mono text-xs/5 md:text-xs/5"
            data-testid="own-skill-description"
          />
        </Field>
        <Field label={t.settings.builtins.instructions} htmlFor={instructions}>
          <Textarea
            id={instructions}
            value={text.instructions}
            onChange={(event) => setDraft({ ...text, instructions: event.target.value })}
            onBlur={commit}
            maxLength={MAX_SKILL_INSTRUCTIONS_LENGTH}
            spellCheck={false}
            className="resize-none font-mono text-xs/5 md:text-xs/5"
            data-testid="own-skill-instructions"
          />
        </Field>
      </div>
    </SkillsPane>
  )
}

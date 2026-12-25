import './skill-text.css'
import { lazy, Suspense, useEffect, useState } from 'react'
import { skillKey, type InstalledSkill, type SkillPlace } from '../../../shared/skills'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { useSkills } from '../../store/skills-store'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { SkillAgents, useSkillAgents } from './skill-agents'
import { SourceName } from './skill-sources'
import {
  PlaceMark,
  PlaceName,
  SkillField,
  SkillFields,
  SkillMenu,
  SkillsPane,
  SkillTitle,
} from './skills-pane'

/** Loaded when a skill first shows, as its editor is large. */
const SkillProse = lazy(() => import('./skill-prose'))

/** What a skill tells agents, read anew with each answer about the skills, one of which may be that it was updated. */
function useInstructions(place: string, skill: InstalledSkill): string | null {
  const [instructions, setInstructions] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void api.readSkill({ place, name: skill.name }).then((text) => {
      if (current) setInstructions(text)
    })
    return () => {
      current = false
    }
  }, [place, skill])
  return instructions
}

/** A skill the user has: what it is for, its scope, the agents that have it, and what it tells them. */
export function SkillView({
  place,
  skill,
  onRemove,
}: {
  place: SkillPlace
  skill: InstalledSkill
  onRemove: () => void
}) {
  const t = useMessages()
  const ref = { place: place.id, name: skill.name }
  const updating = useSkills((state) => state.busy.includes(skillKey(ref)))
  const update = useSkills((state) => state.update)
  const setFolder = useSkills((state) => state.setFolder)
  const agents = useSkillAgents()
  const instructions = useInstructions(place.id, skill)
  const { shared, claude } = skill.folders
  const isFixed = !place.apart || updating
  return (
    <SkillsPane
      testId="skill-view"
      top={
        <>
          <SkillTitle>{skill.name}</SkillTitle>
          {(skill.outdated || updating) && (
            <Button
              size="sm"
              disabled={updating}
              onClick={() => void update([ref])}
              data-testid="skill-update"
            >
              {updating && <Spinner />}
              {t.settings.skills.update}
            </Button>
          )}
          <SkillMenu
            name={skill.name}
            onReveal={() => api.revealSkill(ref)}
            onRemove={onRemove}
            disabled={updating}
          />
        </>
      }
    >
      <p
        className="text-sm wrap-anywhere text-muted-foreground"
        data-testid="skill-description"
        data-user-text=""
      >
        {skill.description}
      </p>
      <SkillFields className="mt-4">
        <SkillField label={t.settings.skills.scope} testId="skill-scope">
          <PlaceMark place={place} />
          <PlaceName place={place} />
        </SkillField>
        <SkillAgents
          agents={agents}
          on={skill.folders}
          // Those that alone have it keep it, or it would be gone, for which there is Remove.
          locked={{ shared: isFixed || !claude, claude: isFixed || !shared }}
          onChange={(folder, on) => void setFolder(ref, folder, on)}
        />
        {skill.source !== null && skill.page !== null && (
          <SkillField label={t.settings.skills.source}>
            <SourceName source={skill.source} page={skill.page} testId="skill-source" />
          </SkillField>
        )}
      </SkillFields>
      {instructions && (
        <div className="skill-text mt-6 border-t pt-5" data-testid="skill-instructions">
          <Suspense fallback={null}>
            <SkillProse key={instructions} markdown={instructions} />
          </Suspense>
        </div>
      )}
    </SkillsPane>
  )
}

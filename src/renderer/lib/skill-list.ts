import type { Skill } from '../../shared/builtins'
import type { PrimaryModifier } from '../../shared/shortcuts'
import { GLOBAL_PLACE, skillKey, type InstalledSkill, type SkillPlace } from '../../shared/skills'

/** A skill in the list of the settings: one the user has, or one Hoot gives the agents of its sessions. */
export type SkillEntry = {
  /** What tells it from the others. */
  key: string
  name: string
  place: SkillPlace
} & ({ skill: InstalledSkill } | { own: Skill })

/** The skills of a place, in the order of their names. */
export interface SkillGroup {
  place: SkillPlace
  entries: SkillEntry[]
}

/** The places that have skills, Hoot's own that are installed among those of every project. */
export function skillGroups(places: readonly SkillPlace[], own: readonly Skill[]): SkillGroup[] {
  return places
    .map((place) => {
      const entries: SkillEntry[] = place.skills.map((skill) => ({
        key: skillKey({ place: place.id, name: skill.name }),
        name: skill.name,
        place,
        skill,
      }))
      if (place.id === GLOBAL_PLACE) {
        for (const skill of own) {
          // By its name alone, as the user may have one of the same name.
          if (skill.installed)
            entries.push({ key: skill.name, name: skill.name, place, own: skill })
        }
        entries.sort((one, other) => one.name.localeCompare(other.name))
      }
      return { place, entries }
    })
    .filter(({ entries }) => entries.length > 0)
}

/**
 * The place skills get installed in when they are to go in a project: the
 * one chosen, by its id, or where that is gone or there is none, the project
 * the user works in, or else the first.
 */
export function placeInProject(
  places: readonly SkillPlace[],
  chosen: string | null,
  worksIn: number | null,
): SkillPlace | undefined {
  const inProjects = places.filter(({ project }) => project !== null)
  return (
    inProjects.find(({ id }) => id === chosen) ??
    inProjects.find(({ project }) => project!.id === worksIn) ??
    inProjects[0]
  )
}

type SkillKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat'
>

/**
 * Whether a key pressed on a skill of the list removes it: ⌫, also with ⌘ as
 * in Finder, on macOS, and Delete on Windows and Linux. A held key removes
 * one only.
 */
export function removesSkill(event: SkillKeyEvent, modifier: PrimaryModifier): boolean {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return false
  if (modifier === 'meta') return event.key === 'Backspace'
  return event.key === 'Delete' && !event.metaKey
}

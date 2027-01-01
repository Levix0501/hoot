/**
 * The skills the user has for the agents of this computer, in every project
 * or in one: folders of instructions that agents read. Hoot adds, updates and
 * removes them as the skills program does (`npx skills`), in the folders it
 * uses, so that either finds what the other did. The skills Hoot comes with
 * are others (see `builtins`).
 */
import type { CodingToolId } from './tools'

/**
 * The two folders agents look for skills in, and whose each is: Claude Code
 * has one of its own, and the other agents share one.
 */
export const SKILL_FOLDERS = {
  claude: ['claude'],
  shared: ['codex', 'opencode', 'antigravity', 'pi', 'deepseek', 'grok'],
} as const satisfies Record<string, readonly CodingToolId[]>

export type SkillFolder = keyof typeof SKILL_FOLDERS

/** A skill the user has. */
export interface InstalledSkill {
  /** What agents know it by; no two of a place have the same. */
  name: string
  /** What it is for, by which an agent tells when to use it. */
  description: string
  /** Where it was added from, as `owner/repo` or an address; `null` for one of the user's own. */
  source: string | null
  /** The page of the source, for the browser, where it has one. */
  page: string | null
  /** Which of the folders it is in: one of them, or both. */
  folders: Record<SkillFolder, boolean>
  /** Whether its source had a newer one when Hoot last checked. */
  outdated: boolean
}

/** Where skills are, for the agents that work there. */
export interface SkillPlace {
  /** What tells it from the others: `GLOBAL_PLACE` for the one every project has skills from. */
  id: string
  /** The project whose agents alone have its skills; `null` for every project. */
  project: { id: number; name: string } | null
  /** The folder in the project whose agents have them, as `apps/web`; empty for the whole project. */
  folder: string
  /**
   * Whether its two folders are apart. Where the user made one of them a link
   * to the other, a skill in one is in both.
   */
  apart: boolean
  /** In the order of their names. */
  skills: InstalledSkill[]
}

export const GLOBAL_PLACE = 'global'

/** A skill of a place, by its name. */
export interface SkillRef {
  place: string
  name: string
}

/** What a change to the skills came to. */
export interface SkillsChange {
  /** The skills as they are now. */
  places: SkillPlace[]
  /** Why the change was not made, or not all of it; `null` when it was. */
  problem: string | null
}

/** A skill that a source has. */
export interface FoundSkill {
  name: string
  description: string
}

/** What looking for the skills of a source came to. */
export type FoundSkills =
  | {
      /** The source, as `owner/repo` or an address, and its page, where it has one. */
      source: string
      page: string | null
      /** Those the user asked for, or the only one, first. */
      skills: FoundSkill[]
      /** The names of these. */
      asked: string[]
    }
  | { problem: string }

/** The longest source the user can type, in UTF-16 code units. */
export const MAX_SKILL_SOURCE_LENGTH = 2_000

/** What tells a skill from every other, those of the same name in other places included. */
export function skillKey({ place, name }: SkillRef): string {
  return `${place}\n${name}`
}

/** The skill named, where the place is there and has it. */
export function findSkill(
  places: readonly SkillPlace[],
  { place, name }: SkillRef,
): InstalledSkill | undefined {
  return places
    .find((candidate) => candidate.id === place)
    ?.skills.find((skill) => skill.name === name)
}

/** The places with one of their skills changed, or without it, where `change` gives `null`. */
export function withSkill(
  places: readonly SkillPlace[],
  { place, name }: SkillRef,
  change: (skill: InstalledSkill) => InstalledSkill | null,
): SkillPlace[] {
  return places.map((candidate) =>
    candidate.id === place
      ? {
          ...candidate,
          skills: candidate.skills.flatMap((skill) =>
            skill.name === name ? (change(skill) ?? []) : skill,
          ),
        }
      : candidate,
  )
}

/**
 * What the folder of a skill is called, as the skills program names it after
 * the skill: by its Latin letters and digits or, where it has none, by those
 * of its own script, with hyphens for what is between them.
 */
export function skillFolderName(skill: string): string {
  const name = skill.toLowerCase().normalize('NFC')
  // Without the dots and hyphens at its ends.
  const [latin = ''] = name.replace(/[^a-z0-9._]+/g, '-').match(/[^.-](.*[^.-])?/) ?? []
  if (/[a-z0-9]/.test(latin)) return latin
  const letters = name
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/(^|-)[\p{M}-]+/gu, '$1')
    .replace(/-$/, '')
  return letters || latin || 'unnamed-skill'
}

/** Whether a place has a skill by that name, whose folder another by it would go in. */
export function placeHasSkill(place: SkillPlace, name: string): boolean {
  return place.skills.some((skill) => skillFolderName(skill.name) === skillFolderName(name))
}

/**
 * Whether a text names where skills are to be found, rather than one of the
 * sources Hoot lists: an address, as of a repository or of a page about it,
 * `owner/repo`, a folder of this computer, or the command that adds skills
 * from one of these.
 */
export function namesSkillSource(text: string): boolean {
  return (
    text.length <= MAX_SKILL_SOURCE_LENGTH &&
    (/^(\S*[/\\]\S+|([a-z]:|\.{0,2})[/\\].*\S)$/i.test(text.trim()) ||
      /(^|\s)skills(@\S+)?\s+(add|a|install|i)\s+\S/.test(text))
  )
}

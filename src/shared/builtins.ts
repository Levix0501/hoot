/**
 * The prompts and the skills Hoot comes with, which the user manages in the
 * settings: what Hoot tells the agents that name and write issues and the
 * one that merges a worktree, and the skills it gives the agents of its
 * sessions. The user can write their own text in place of each and go back
 * to Hoot's, and can uninstall a skill and install it again.
 */

/** The prompts, in the order the settings list them. */
export const PROMPT_IDS = ['issue-namer', 'issue-writer', 'merge'] as const

export type PromptId = (typeof PROMPT_IDS)[number]

/** A text Hoot comes with, which the user can write their own in place of. */
interface BuiltIn<T> {
  /** The one in use: the user's own, or Hoot's. */
  text: T
  /** Hoot's own, which the user can go back to. */
  builtIn: T
}

export interface Prompt extends BuiltIn<string> {
  id: PromptId
}

/** What a skill's file says besides its name. */
export interface SkillText {
  /** What the skill is for, by which an agent tells when to use it: one line. */
  description: string
  /** What an agent that uses it is told, in Markdown. */
  instructions: string
}

export interface Skill extends BuiltIn<SkillText> {
  /** What agents know it by, and what its folder is called. */
  name: string
  /** Whether Hoot gives it to the sessions it starts. */
  installed: boolean
}

export interface Builtins {
  prompts: Prompt[]
  skills: Skill[]
}

/**
 * The longest prompt the user can write, in UTF-16 code units: some agents
 * take theirs on the command line, which on Windows holds 32,767 of them,
 * with everything else on it.
 */
export const MAX_PROMPT_TEXT_LENGTH = 20_000

/** The longest description of a skill, in UTF-16 code units, which is the longest agents take. */
export const MAX_SKILL_DESCRIPTION_LENGTH = 1_024

/** The longest instructions of a skill the user can write, in UTF-16 code units. */
export const MAX_SKILL_INSTRUCTIONS_LENGTH = 20_000

/**
 * What stands in the merge prompt for what to merge: each branch, the one it
 * goes into, and where (see `mergeRequest`).
 */
export const BRANCHES_VARIABLE = '{{branches}}'

export function sameSkillText(one: SkillText, other: SkillText): boolean {
  return one.description === other.description && one.instructions === other.instructions
}

/** Whether a prompt has the user's own text in place of Hoot's. */
export function promptEdited(prompt: Prompt): boolean {
  return prompt.text !== prompt.builtIn
}

/** Whether a skill has the user's own text in place of Hoot's. */
export function skillEdited(skill: Skill): boolean {
  return !sameSkillText(skill.text, skill.builtIn)
}

/**
 * A text as Hoot keeps it: with plain line breaks, without the control
 * characters a paste can bring in, which no command line takes, and without
 * the blank space around it.
 */
export function tidyText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, '\n')
      // oxlint-disable-next-line no-control-regex
      .replace(/[\0-\x08\x0b-\x1f\x7f]/g, '')
      .trim()
  )
}

/** A skill's text as Hoot keeps it, its description on one line, as its file has it. */
export function tidySkillText(text: SkillText): SkillText {
  return {
    description: tidyText(text.description).replace(/\s+/g, ' '),
    instructions: tidyText(text.instructions),
  }
}

/**
 * The prompts and skills with a text in a prompt's place, Hoot's own to
 * restore it; as they were where that changes nothing, as for a blank one.
 */
export function withPrompt(builtins: Builtins, id: PromptId, text: string): Builtins {
  const tidy = tidyText(text)
  const prompt = builtins.prompts.find((candidate) => candidate.id === id)
  if (prompt === undefined || tidy === '' || tidy === prompt.text) return builtins
  return {
    ...builtins,
    prompts: builtins.prompts.map((candidate) =>
      candidate === prompt ? { ...prompt, text: tidy } : candidate,
    ),
  }
}

/** The prompts and skills with `changed` in the place of the skill it was. */
function withChangedSkill(builtins: Builtins, changed: Skill): Builtins {
  return {
    ...builtins,
    skills: builtins.skills.map((skill) => (skill.name === changed.name ? changed : skill)),
  }
}

/**
 * The prompts and skills with a text in a skill's place, Hoot's own to
 * restore it; whatever of it is blank stays as it was, and all of them where
 * that changes nothing.
 */
export function withSkill(builtins: Builtins, name: string, text: SkillText): Builtins {
  const skill = builtins.skills.find((candidate) => candidate.name === name)
  if (skill === undefined) return builtins
  const tidy = tidySkillText(text)
  const next = {
    description: tidy.description || skill.text.description,
    instructions: tidy.instructions || skill.text.instructions,
  }
  return sameSkillText(next, skill.text)
    ? builtins
    : withChangedSkill(builtins, { ...skill, text: next })
}

/** The prompts and skills with a skill installed or uninstalled; as they were where it is already. */
export function withSkillInstalled(builtins: Builtins, name: string, installed: boolean): Builtins {
  const skill = builtins.skills.find((candidate) => candidate.name === name)
  if (skill === undefined || skill.installed === installed) return builtins
  return withChangedSkill(builtins, { ...skill, installed })
}

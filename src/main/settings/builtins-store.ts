import { EventEmitter } from 'node:events'
import Conf from 'conf'
import {
  PROMPT_IDS,
  promptEdited,
  tidySkillText,
  tidyText,
  withPrompt,
  withSkill,
  withSkillInstalled,
  type Builtins,
  type PromptId,
  type Skill,
  type SkillText,
} from '../../shared/builtins'
import type { BuiltInSkill } from '../session/session-skills'

interface StoredSettings {
  /** The user's own texts of the prompts they wrote anew, by the prompts' ids. */
  prompts?: Record<string, unknown>
  /** What the user changed of the skills, by the skills' names (see `storedSkill`). */
  skills?: Record<string, unknown>
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** A stored text, or Hoot's own where there is none. */
function textOf(value: unknown, builtIn: string): string {
  const text = typeof value === 'string' ? tidyText(value) : ''
  return text === '' ? builtIn : text
}

/** What is stored of a skill: only what the user changed; `null` for nothing. */
function storedSkill({ installed, text, builtIn }: Skill): Record<string, unknown> | null {
  const stored = {
    ...(installed ? {} : { installed: false }),
    ...(text.description === builtIn.description ? {} : { description: text.description }),
    ...(text.instructions === builtIn.instructions ? {} : { instructions: text.instructions }),
  }
  return Object.keys(stored).length === 0 ? null : stored
}

/**
 * The prompts and skills Hoot comes with, as the user has them, kept in
 * `settings.json` in the user data directory: only what the user changed, so
 * that whatever they left as it was is what the Hoot that runs comes with.
 * What an entry this Hoot does not know holds stays there. Conf reads the
 * file before every change and writes all of it, so the settings do not
 * overwrite each other.
 */
export class BuiltinsStore extends EventEmitter<{ changed: [] }> {
  private readonly config: Conf<StoredSettings>
  private builtins: Builtins

  constructor(
    directory: string,
    /** What this Hoot comes with. */
    own: { prompts: Readonly<Record<PromptId, string>>; skills: readonly BuiltInSkill[] },
  ) {
    super()
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    const prompts = recordOf(this.config.get('prompts'))
    const skills = recordOf(this.config.get('skills'))
    this.builtins = {
      prompts: PROMPT_IDS.map((id) => ({
        id,
        text: textOf(prompts[id], own.prompts[id]),
        builtIn: own.prompts[id],
      })),
      skills: own.skills.map(({ name, builtIn }) => {
        const stored = recordOf(skills[name])
        return {
          name,
          installed: stored.installed !== false,
          text: tidySkillText({
            description: textOf(stored.description, builtIn.description),
            instructions: textOf(stored.instructions, builtIn.instructions),
          }),
          builtIn,
        }
      }),
    }
  }

  all(): Builtins {
    return this.builtins
  }

  /** A prompt's text, as the user has it now. */
  prompt(id: PromptId): string {
    return this.builtins.prompts.find((prompt) => prompt.id === id)!.text
  }

  /** Puts a text in a prompt's place (see `withPrompt`). */
  setPrompt(id: PromptId, text: string): void {
    this.change(withPrompt(this.builtins, id, text))
  }

  /** Puts a text in a skill's place (see `withSkill`). */
  setSkill(name: string, text: SkillText): void {
    this.change(withSkill(this.builtins, name, text))
  }

  /** Installs a skill in the sessions that start from now on, or uninstalls it from them. */
  setSkillInstalled(name: string, installed: boolean): void {
    this.change(withSkillInstalled(this.builtins, name, installed))
  }

  private change(next: Builtins): void {
    const last = this.builtins
    if (next === last) return
    this.builtins = next
    try {
      if (next.prompts !== last.prompts) {
        this.save(
          'prompts',
          next.prompts.map((prompt) => [prompt.id, promptEdited(prompt) ? prompt.text : null]),
        )
      }
      if (next.skills !== last.skills) {
        this.save(
          'skills',
          next.skills.map((skill) => [skill.name, storedSkill(skill)]),
        )
      }
    } catch (error) {
      // The change still applies until Hoot quits.
      console.error('Could not save the prompts and skills:', error)
    }
    this.emit('changed')
  }

  /** Saves what is stored of each prompt or skill, `null` for nothing, by its key. */
  private save(kind: keyof StoredSettings, entries: Array<[key: string, value: unknown]>): void {
    const known = new Set(entries.map(([key]) => key))
    const unknown = Object.entries(recordOf(this.config.get(kind))).filter(
      ([key]) => !known.has(key),
    )
    const stored = Object.fromEntries([
      ...unknown,
      ...entries.filter(([, value]) => value !== null),
    ])
    if (Object.keys(stored).length === 0) this.config.delete(kind)
    else this.config.set(kind, stored)
  }
}

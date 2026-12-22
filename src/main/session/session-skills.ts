import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { skillEdited, tidySkillText, type Skill, type SkillText } from '../../shared/builtins'
import { agentSkillsFolder } from './antigravity-hooks'

/** The file of a skill, in the skill's folder. */
const SKILL_FILE = 'SKILL.md'

/**
 * The file of a skill, as every agent reads one: its name and description on
 * top, as YAML, then its instructions. The description is quoted, so that
 * nothing in it is taken for YAML, as a colon would be.
 */
export function skillFile(name: string, text: SkillText): string {
  return [
    '---',
    `name: ${name}`,
    `description: ${JSON.stringify(text.description)}`,
    '---',
    '',
    text.instructions,
    '',
  ].join('\n')
}

/** What the file of a skill says (see `skillFile`), its description quoted or not; `null` for no such file. */
export function parseSkillFile(file: string): SkillText | null {
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file.replaceAll('\r\n', '\n'))
  const written = parts && /^description: *(.+)$/m.exec(parts[1]!)?.[1]
  if (!written) return null
  try {
    const description = written.startsWith('"') ? (JSON.parse(written) as string) : written
    return tidySkillText({ description, instructions: parts[2]! })
  } catch {
    return null
  }
}

/** A skill Hoot comes with. */
export type BuiltInSkill = Pick<Skill, 'name' | 'builtIn'>

/** The skills Hoot comes with, each in a folder of its name in `folder` (see `agentSkillsFolder`). */
export function builtInSkills(folder: string): BuiltInSkill[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted()
      .flatMap((name) => {
        const builtIn = parseSkillFile(readFileSync(path.join(folder, name, SKILL_FILE), 'utf8'))
        return builtIn === null ? [] : [{ name, builtIn }]
      })
  } catch (error) {
    console.error('Could not read the skills Hoot comes with:', error)
    return []
  }
}

/** What a session gets of the skills Hoot gives agents. */
export interface GivenSkills {
  /**
   * The folder of Antigravity CLI's hooks (see `antigravityHooksFolder`),
   * which holds the skills too (see `agentSkillsFolder`).
   */
  hooksFolder: string
  /** The folder of each skill, in `hooksFolder`; none once the user uninstalled them all. */
  skills: string[]
}

/** The files in a folder and in its folders, by their paths in it, in the paths' order. */
async function filesIn(folder: string): Promise<Map<string, Buffer>> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .toSorted()
  return new Map(
    await Promise.all(
      files.map(async (file) => [file, await fs.readFile(path.join(folder, file))] as const),
    ),
  )
}

/**
 * The skills the sessions get, as the user has them (see `Skill`): Hoot's
 * own, where Hoot has them, until the user uninstalls one or writes one
 * anew; from then on, those of a copy of Hoot's folder of hooks and skills
 * without the ones uninstalled, and with the user's text of the others. Each
 * copy is in a folder named after what it holds, and stays as it is: a
 * session goes on with the skills it started with, whatever the user changes
 * meanwhile.
 */
export class SessionSkills {
  /** Settles once the copies asked for so far are made: one at a time, so that none is read half written. */
  private copying: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly options: {
      /** The folder the copies go in, those of sessions that run staying there. */
      folder: string
      /** The skills as the user has them now. */
      skills(): readonly Skill[]
    },
  ) {}

  /**
   * What the next session gets, of the skills in Hoot's own folder of hooks
   * and skills, `hooksFolder`. Where no copy of it can be made, the session
   * gets that one: Antigravity CLI is not started without its hooks.
   */
  async given(hooksFolder: string): Promise<GivenSkills> {
    const skills = this.options.skills()
    const installed = skills.filter((skill) => skill.installed)
    let folder = hooksFolder
    if (installed.length < skills.length || installed.some(skillEdited)) {
      const copy = this.copying.then(() => this.copy(hooksFolder, skills))
      this.copying = copy.catch(() => {})
      try {
        folder = await copy
      } catch (error) {
        console.error("Could not write the sessions' skills:", error)
      }
    }
    return {
      hooksFolder: folder,
      skills: installed.map((skill) => path.join(agentSkillsFolder(folder), skill.name)),
    }
  }

  /** Makes the copy of `hooksFolder` with the skills as the user has them, or finds it made. */
  private async copy(hooksFolder: string, skills: readonly Skill[]): Promise<string> {
    const files = await filesIn(hooksFolder)
    const skillsFolder = path.relative(hooksFolder, agentSkillsFolder(hooksFolder))
    for (const skill of skills) {
      const folder = path.join(skillsFolder, skill.name)
      if (!skill.installed) {
        for (const file of files.keys()) {
          if (file.startsWith(`${folder}${path.sep}`)) files.delete(file)
        }
      } else if (skillEdited(skill)) {
        files.set(path.join(folder, SKILL_FILE), Buffer.from(skillFile(skill.name, skill.text)))
      }
    }
    const hash = createHash('sha256')
    for (const [file, content] of files) hash.update(`${file}\0${content.length}\0`).update(content)
    // Under the name of Hoot's own, which Antigravity CLI shows among the session's folders.
    const target = path.join(
      this.options.folder,
      hash.digest('hex').slice(0, 16),
      path.basename(hooksFolder),
    )
    for (const [file, content] of files) {
      const copied = path.join(target, file)
      const there = await fs.readFile(copied).catch(() => null)
      if (there?.equals(content)) continue
      await fs.mkdir(path.dirname(copied), { recursive: true })
      await fs.writeFile(copied, content)
    }
    return target
  }
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BROWSER_SKILL } from '../../shared/browser'
import {
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_INSTRUCTIONS_LENGTH,
  tidySkillText,
  type Skill,
} from '../../shared/builtins'
import { removeTestFolder } from '../test-support'
import { agentSkillsFolder, antigravityHooksFolder } from './antigravity-hooks'
import { builtInSkills, parseSkillFile, SessionSkills, skillFile } from './session-skills'

let root: string

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-session-skills-')))
})

afterEach(() => removeTestFolder(root))

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

const read = (file: string) => fs.readFileSync(file, 'utf8')

const BROWSER = { description: 'Looks at pages.', instructions: 'Run it.' }
const NOTES = { description: 'Takes notes.', instructions: 'Write it down.' }

/** Hoot's folder of hooks and skills, as the repository has it, with two skills. */
function hooksFolder(): string {
  const folder = path.join(root, 'antigravity-hooks')
  write(path.join(folder, '.agents', 'hooks.json'), '{"hooks":{}}')
  for (const [name, text] of [
    ['browser', BROWSER],
    ['notes', NOTES],
  ] as const) {
    write(
      path.join(agentSkillsFolder(folder), name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${text.description}\n---\n\n${text.instructions}\n`,
    )
  }
  return folder
}

const skill = (name: string, builtIn: typeof BROWSER, changes: Partial<Skill> = {}): Skill => ({
  name,
  installed: true,
  text: builtIn,
  builtIn,
  ...changes,
})

describe('a skill’s file', () => {
  it('says what it is given, whatever YAML would make of it', () => {
    const text = {
      description: 'Use it: for "pages", \\ and # 网页 {a: b}',
      instructions: '# Pages\n\n---\n\nRun `hoot browser url`: it prints the address.',
    }
    const file = skillFile('browser', text)
    expect(file.split('\n').slice(0, 2)).toEqual(['---', 'name: browser'])
    expect(parseSkillFile(file)).toEqual(text)
    expect(parseSkillFile(file.replaceAll('\n', '\r\n'))).toEqual(text)
  })

  it('is read with its description in quotes or not, and not without one', () => {
    expect(parseSkillFile('---\nname: a\ndescription: Looks at pages.\n---\n\nRun it.\n')).toEqual(
      BROWSER,
    )
    expect(parseSkillFile('---\nname: a\n---\nRun it.')).toBeNull()
    expect(parseSkillFile('---\nname: a\ndescription: "Looks\n---\nRun it.')).toBeNull()
    expect(parseSkillFile('Run it.')).toBeNull()
  })
})

describe('builtInSkills', () => {
  it('are those in the repository, as they can be kept, and restored, in the settings', () => {
    const skills = builtInSkills(
      agentSkillsFolder(
        antigravityHooksFolder({
          packaged: false,
          resourcesPath: '',
          appPath: path.resolve(import.meta.dirname, '..', '..', '..'),
        }),
      ),
    )
    expect(skills.map(({ name }) => name)).toContain(BROWSER_SKILL)
    for (const { builtIn } of skills) {
      expect(tidySkillText(builtIn)).toEqual(builtIn)
      expect(builtIn.description.length).toBeLessThanOrEqual(MAX_SKILL_DESCRIPTION_LENGTH)
      expect(builtIn.instructions.length).toBeLessThanOrEqual(MAX_SKILL_INSTRUCTIONS_LENGTH)
    }
  })

  it('are none where the folder is not there', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(builtInSkills(path.join(root, 'missing'))).toEqual([])
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
  })
})

/** Where the copies go. */
const copies = () => path.join(root, 'session-settings', 'skills')

/** The file of the first skill in a folder of hooks and skills. */
const browserFile = (folder: string) => path.join(agentSkillsFolder(folder), 'browser', 'SKILL.md')

describe('SessionSkills', () => {
  let skills: Skill[]
  let sessionSkills: SessionSkills

  beforeEach(() => {
    skills = [skill('browser', BROWSER), skill('notes', NOTES)]
    sessionSkills = new SessionSkills({ folder: copies(), skills: () => skills })
  })

  it("gives Hoot's own folder while the user changed nothing", async () => {
    const own = hooksFolder()
    expect(await sessionSkills.given(own)).toEqual({
      hooksFolder: own,
      skills: [
        path.join(agentSkillsFolder(own), 'browser'),
        path.join(agentSkillsFolder(own), 'notes'),
      ],
    })
    expect(fs.existsSync(copies())).toBe(false)
  })

  it('gives a copy without the skills uninstalled, the hooks in it still', async () => {
    const own = hooksFolder()
    skills = [skill('browser', BROWSER, { installed: false }), skill('notes', NOTES)]
    const given = await sessionSkills.given(own)
    expect(path.basename(given.hooksFolder)).toBe('antigravity-hooks')
    expect(given.hooksFolder).not.toBe(own)
    expect(given.skills).toEqual([path.join(agentSkillsFolder(given.hooksFolder), 'notes')])
    expect(fs.readdirSync(agentSkillsFolder(given.hooksFolder))).toEqual(['notes'])
    expect(read(path.join(given.hooksFolder, '.agents', 'hooks.json'))).toBe('{"hooks":{}}')
    // Hoot's own stays as it is.
    expect(fs.readdirSync(agentSkillsFolder(own))).toEqual(['browser', 'notes'])

    skills = skills.map((one) => ({ ...one, installed: false }))
    const none = await sessionSkills.given(own)
    expect(none.skills).toEqual([])
    expect(fs.existsSync(agentSkillsFolder(none.hooksFolder))).toBe(false)
    expect(read(path.join(none.hooksFolder, '.agents', 'hooks.json'))).toBe('{"hooks":{}}')
  })

  it("gives a copy with the user's text of a skill, and leaves the copies before as they are", async () => {
    const own = hooksFolder()
    const edit = (instructions: string) => {
      skills = [
        skill('browser', BROWSER, { text: { ...BROWSER, instructions } }),
        skill('notes', NOTES),
      ]
      return sessionSkills.given(own)
    }
    const first = await edit('My way.')
    expect(parseSkillFile(read(browserFile(first.hooksFolder)))).toEqual({
      ...BROWSER,
      instructions: 'My way.',
    })
    expect(first.skills).toHaveLength(2)
    const second = await edit('Another way.')
    expect(second.hooksFolder).not.toBe(first.hooksFolder)
    expect(read(browserFile(first.hooksFolder))).toContain('My way.')
    expect(read(browserFile(own))).toContain('Run it.')
    // The same text gives the same copy, made again where it is gone.
    fs.rmSync(copies(), { recursive: true })
    expect(await edit('My way.')).toEqual(first)
    expect(read(browserFile(first.hooksFolder))).toContain('My way.')
  })

  it('takes the user’s text of a skill uninstalled as nothing to give', async () => {
    const own = hooksFolder()
    skills = [skill('browser', BROWSER, { installed: false }), skill('notes', NOTES)]
    const plain = await sessionSkills.given(own)
    skills = [skill('browser', BROWSER, { installed: false, text: NOTES }), skill('notes', NOTES)]
    expect(await sessionSkills.given(own)).toEqual(plain)
  })

  it("gives Hoot's own folder where the copy cannot be made", async () => {
    const own = hooksFolder()
    write(path.join(root, 'session-settings'), 'A file where the folder goes.')
    skills = [skill('browser', BROWSER, { installed: false }), skill('notes', NOTES)]
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sessionSkills.given(own)).toEqual({
      hooksFolder: own,
      skills: [path.join(agentSkillsFolder(own), 'notes')],
    })
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
  })
})

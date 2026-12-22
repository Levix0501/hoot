import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BROWSER_SKILL } from '../../shared/browser'
import { agentSkillsFolder, antigravityHooksFolder } from './antigravity-hooks'

/** The folder of the hooks and skills as the repository has it. */
const repositoryFolder = antigravityHooksFolder({
  packaged: false,
  resourcesPath: '',
  appPath: path.resolve(import.meta.dirname, '..', '..', '..'),
})

describe('agentSkillsFolder', () => {
  it('is the folder of skills Antigravity CLI finds in a folder of its workspace', () => {
    expect(
      agentSkillsFolder('/Applications/Hoot.app/Contents/Resources/antigravity-hooks', 'darwin'),
    ).toBe('/Applications/Hoot.app/Contents/Resources/antigravity-hooks/.agents/skills')
    expect(agentSkillsFolder('C:\\Hoot\\resources\\antigravity-hooks', 'win32')).toBe(
      'C:\\Hoot\\resources\\antigravity-hooks\\.agents\\skills',
    )
  })
})

describe('the skill Hoot gives agents', () => {
  it('is one each agent takes: named after its folder, with a short description', () => {
    const text = fs.readFileSync(
      path.join(agentSkillsFolder(repositoryFolder), BROWSER_SKILL, 'SKILL.md'),
      'utf8',
    )
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
    const fields = Object.fromEntries(
      front.split('\n').map((line) => {
        const at = line.indexOf(': ')
        return [line.slice(0, at), line.slice(at + 2)]
      }),
    )
    expect(Object.keys(fields)).toEqual(['name', 'description'])
    // Claude Code names a skill after its folder, and Antigravity CLI warns of another name.
    expect(fields.name).toBe(BROWSER_SKILL)
    // Pi's rules: lowercase letters, digits and hyphens, at most 64; a description of at most 1,024.
    expect(fields.name).toMatch(/^[a-z0-9-]{1,64}$/)
    expect(fields.description!.length).toBeLessThanOrEqual(1_024)
    // Antigravity CLI before 1.3.6 could not load a description with a colon not in quotes.
    expect(fields.description).not.toContain(':')
    // Antigravity CLI takes up to 24 KB.
    expect(Buffer.byteLength(text)).toBeLessThan(24 * 1_024)
  })
})

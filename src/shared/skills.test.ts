import { describe, expect, it } from 'vitest'
import {
  findSkill,
  GLOBAL_PLACE,
  MAX_SKILL_SOURCE_LENGTH,
  namesSkillSource,
  placeHasSkill,
  SKILL_FOLDERS,
  skillFolderName,
  withSkill,
  type InstalledSkill,
  type SkillPlace,
} from './skills'
import { CODING_TOOL_IDS } from './tools'

describe('SKILL_FOLDERS', () => {
  it('gives every agent but Claude Code the folder the others share', () => {
    expect(SKILL_FOLDERS.shared).toEqual(CODING_TOOL_IDS.filter((tool) => tool !== 'claude'))
    expect(SKILL_FOLDERS.claude).toEqual(['claude'])
  })
})

function skill(name: string): InstalledSkill {
  return {
    name,
    description: `What ${name} is for.`,
    source: null,
    page: null,
    folders: { claude: true, shared: true },
    outdated: false,
  }
}

function place(id: string, skills: InstalledSkill[]): SkillPlace {
  const project = id === GLOBAL_PLACE ? null : { id: 1, name: 'shop' }
  return { id, project, folder: '', apart: true, skills }
}

const places = [
  place(GLOBAL_PLACE, [skill('one'), skill('two')]),
  place('1/', [skill('one'), skill('My Skill')]),
]

describe('withSkill', () => {
  it('changes a skill of the place named, and none of the same name elsewhere', () => {
    const ref = { place: '1/', name: 'one' }
    const changed = withSkill(places, ref, (one) => ({ ...one, outdated: true }))
    expect(changed[0]).toBe(places[0])
    expect(findSkill(changed, ref)).toEqual({ ...skill('one'), outdated: true })
    expect(withSkill(places, ref, () => null)[1]).toEqual(place('1/', [skill('My Skill')]))
    expect(withSkill(places, { place: '1/', name: 'gone' }, () => null)).toEqual(places)
  })
})

describe('skillFolderName', () => {
  it.each([
    ['My Skill', 'my-skill'],
    ['--ce:review..', 'ce-review'],
    ['Über uns', 'ber-uns'],
    ['代码 审查！', '代码-审查'],
    ['_', '_'],
    ['*', 'unnamed-skill'],
    ['', 'unnamed-skill'],
  ])('has %j in %j', (name, folder) => {
    expect(skillFolderName(name)).toBe(folder)
  })
})

describe('placeHasSkill', () => {
  it('goes by the folder a skill of that name would be in', () => {
    expect(placeHasSkill(places[0]!, 'one')).toBe(true)
    expect(placeHasSkill(places[0]!, 'my-skill')).toBe(false)
    expect(placeHasSkill(places[1]!, 'my-skill')).toBe(true)
    const chinese = place(GLOBAL_PLACE, [skill('代码审查')])
    expect(placeHasSkill(chinese, '代码审查')).toBe(true)
    expect(placeHasSkill(chinese, '写作')).toBe(false)
  })
})

describe('namesSkillSource', () => {
  it.each([
    'owner/repo',
    ' https://github.com/owner/repo/tree/main/skills/one ',
    'skills.sh/owner/repo/one',
    'git@github.com:owner/repo.git',
    './skills',
    '/Users/me/My skills',
    'C:\\Users\\me\\My skills',
    'npx skills add owner/repo --skill one',
    'npx -y skills@latest add owner/repo',
  ])('takes %j', (text) => {
    expect(namesSkillSource(text)).toBe(true)
  })

  it.each(['', 'vercel', 'vercel/', 'Hugging Face', 'the skills and/or prompts', 'skills add'])(
    'leaves %j',
    (text) => {
      expect(namesSkillSource(text)).toBe(false)
    },
  )

  it('leaves what is too long to look for', () => {
    expect(namesSkillSource(`owner/${'r'.repeat(MAX_SKILL_SOURCE_LENGTH)}`)).toBe(false)
  })
})

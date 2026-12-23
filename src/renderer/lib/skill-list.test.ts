import { describe, expect, it } from 'vitest'
import type { Skill } from '../../shared/builtins'
import { GLOBAL_PLACE, type SkillPlace } from '../../shared/skills'
import { placeInProject, removesSkill, skillGroups } from './skill-list'

function placeWith(id: string, names: string[] = []): SkillPlace {
  return {
    id,
    project: id === GLOBAL_PLACE ? null : { id: Number.parseInt(id), name: `project ${id}` },
    folder: '',
    apart: true,
    skills: names.map((name) => ({
      name,
      description: '',
      source: null,
      page: null,
      folders: { claude: true, shared: true },
      outdated: false,
    })),
  }
}

function ownSkill(name: string, installed: boolean): Skill {
  const text = { description: '', instructions: '' }
  return { name, installed, text, builtIn: text }
}

const names = (groups: ReturnType<typeof skillGroups>) =>
  groups.map(({ place, entries }) => [place.id, ...entries.map(({ name }) => name)])

describe('the list of skills', () => {
  it('has the skills of each place that has some, with those of Hoot by their names', () => {
    const places = [
      placeWith(GLOBAL_PLACE, ['deploy', 'write']),
      placeWith('1/', []),
      placeWith('1/web', ['forms']),
    ]
    const own = [ownSkill('hoot-browser', true), ownSkill('hoot-other', false)]
    expect(names(skillGroups(places, own))).toEqual([
      [GLOBAL_PLACE, 'deploy', 'hoot-browser', 'write'],
      ['1/web', 'forms'],
    ])
  })

  it("has Hoot's skills where the user has none, and nothing without them", () => {
    const places = [placeWith(GLOBAL_PLACE, []), placeWith('1/', [])]
    expect(names(skillGroups(places, [ownSkill('hoot-browser', true)]))).toEqual([
      [GLOBAL_PLACE, 'hoot-browser'],
    ])
    expect(skillGroups(places, [ownSkill('hoot-browser', false)])).toEqual([])
  })

  it('tells skills of the same name apart', () => {
    const places = [
      placeWith(GLOBAL_PLACE, ['deploy', 'hoot-browser']),
      placeWith('1/', ['deploy']),
    ]
    const keys = skillGroups(places, [ownSkill('hoot-browser', true)]).flatMap(({ entries }) =>
      entries.map(({ key }) => key),
    )
    expect(new Set(keys).size).toBe(4)
  })
})

describe('the place in a project to install skills in', () => {
  const places = [GLOBAL_PLACE, '1/', '1/web', '2/', '2/docs'].map((id) => placeWith(id))
  const chosenOf = (chosen: string | null, worksIn: number | null) =>
    placeInProject(places, chosen, worksIn)?.id

  it('is the one chosen, or the project the user works in, or the first', () => {
    expect(chosenOf('1/web', 2)).toBe('1/web')
    expect(chosenOf(null, 2)).toBe('2/')
    expect(chosenOf('3/', 2)).toBe('2/')
    expect(chosenOf(null, null)).toBe('1/')
    // As one of another computer, or one just added.
    expect(chosenOf(null, 9)).toBe('1/')
  })

  it('is none without a project', () => {
    expect(placeInProject([placeWith(GLOBAL_PLACE)], '1/', 1)).toBeUndefined()
  })
})

const press = (key: string, held: Partial<Parameters<typeof removesSkill>[0]> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  ...held,
})

describe('the key that removes a skill', () => {
  it('is ⌫ on macOS, also with ⌘', () => {
    expect(removesSkill(press('Backspace'), 'meta')).toBe(true)
    expect(removesSkill(press('Backspace', { metaKey: true }), 'meta')).toBe(true)
    expect(removesSkill(press('Delete'), 'meta')).toBe(false)
  })

  it('is Delete on Windows and Linux', () => {
    expect(removesSkill(press('Delete'), 'ctrl')).toBe(true)
    expect(removesSkill(press('Backspace'), 'ctrl')).toBe(false)
    expect(removesSkill(press('Delete', { metaKey: true }), 'ctrl')).toBe(false)
  })

  it('removes nothing while it is held, or with other keys', () => {
    for (const held of [
      { repeat: true },
      { ctrlKey: true },
      { altKey: true },
      { shiftKey: true },
    ]) {
      expect(removesSkill(press('Backspace', held), 'meta')).toBe(false)
      expect(removesSkill(press('Delete', held), 'ctrl')).toBe(false)
    }
  })
})

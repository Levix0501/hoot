import { describe, expect, it } from 'vitest'
import {
  promptEdited,
  skillEdited,
  tidySkillText,
  tidyText,
  withPrompt,
  withSkill,
  withSkillInstalled,
  type Builtins,
} from './builtins'

const BROWSER = { description: 'Looks at pages.', instructions: 'Run it.' }

const builtins: Builtins = {
  prompts: [
    { id: 'issue-writer', text: 'Write issues.', builtIn: 'Write issues.' },
    { id: 'merge', text: 'Merge it.', builtIn: 'Merge it.' },
  ],
  skills: [
    { name: 'browser', installed: true, text: BROWSER, builtIn: BROWSER },
    { name: 'other', installed: true, text: BROWSER, builtIn: BROWSER },
  ],
}

describe('tidyText', () => {
  it('keeps plain line breaks and tabs, without the space around the text', () => {
    expect(tidyText('\n  One\r\n\tTwo\rThree  \n')).toBe('One\n\tTwo\nThree')
  })

  it('drops the control characters a paste can bring in', () => {
    expect(tidyText('A\0B\x1b[31mC\x7f')).toBe('AB[31mC')
    expect(tidyText('\0 \n')).toBe('')
  })
})

describe('tidySkillText', () => {
  it('puts the description on one line, and leaves the instructions their own', () => {
    expect(
      tidySkillText({ description: ' Looks\n  at pages. ', instructions: 'A\n\nB\n' }),
    ).toEqual({ description: 'Looks at pages.', instructions: 'A\n\nB' })
  })
})

describe('withPrompt', () => {
  it("puts the user's text in one prompt's place, and Hoot's back", () => {
    const edited = withPrompt(builtins, 'merge', ' Squash it.\n')
    expect(edited.prompts.map((prompt) => prompt.text)).toEqual(['Write issues.', 'Squash it.'])
    expect(edited.prompts.map(promptEdited)).toEqual([false, true])
    expect(edited.skills).toBe(builtins.skills)
    expect(withPrompt(edited, 'merge', 'Merge it.')).toEqual(builtins)
  })

  it('changes nothing for a blank text, or the one there is', () => {
    expect(withPrompt(builtins, 'merge', ' \n')).toBe(builtins)
    expect(withPrompt(builtins, 'merge', 'Merge it. ')).toBe(builtins)
  })
})

describe('withSkill', () => {
  it("puts the user's text in one skill's place, and Hoot's back", () => {
    const own = { description: 'Mine.', instructions: 'My way.' }
    const edited = withSkill(builtins, 'browser', own)
    expect(edited.skills.map((skill) => skill.text)).toEqual([own, BROWSER])
    expect(edited.skills.map(skillEdited)).toEqual([true, false])
    expect(edited.prompts).toBe(builtins.prompts)
    expect(withSkill(edited, 'browser', BROWSER)).toEqual(builtins)
  })

  it('leaves what is blank as it was', () => {
    const edited = withSkill(builtins, 'browser', { description: ' ', instructions: 'My way.' })
    expect(edited.skills[0]?.text).toEqual({
      description: 'Looks at pages.',
      instructions: 'My way.',
    })
    expect(withSkill(builtins, 'browser', { description: '', instructions: '' })).toBe(builtins)
  })

  it('changes nothing for a skill Hoot does not come with', () => {
    expect(withSkill(builtins, 'mine', BROWSER)).toBe(builtins)
  })
})

describe('withSkillInstalled', () => {
  it("uninstalls one skill and installs it again, with the user's text", () => {
    const own = { description: 'Mine.', instructions: 'My way.' }
    const edited = withSkill(builtins, 'browser', own)
    const without = withSkillInstalled(edited, 'browser', false)
    expect(without.skills.map((skill) => skill.installed)).toEqual([false, true])
    expect(without.skills[0]?.text).toEqual(own)
    expect(withSkillInstalled(without, 'browser', true)).toEqual(edited)
  })

  it('changes nothing for one that is as asked already, or that Hoot does not come with', () => {
    expect(withSkillInstalled(builtins, 'browser', true)).toBe(builtins)
    expect(withSkillInstalled(builtins, 'mine', false)).toBe(builtins)
  })
})

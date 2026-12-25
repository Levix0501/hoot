import { afterEach, describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../shared/i18n/languages'
import { messages } from '../../shared/i18n/messages'
import { setLanguage } from '../../shared/i18n/set-language'
import { isEmoji } from '../../shared/project-icons'
import emoji from './emoji/emoji.json'
import { cellTo, EMOJI_GROUPS, findIcons, ownIcons, type IconChoice } from './icon-choices'

afterEach(() => setLanguage('en'))

describe('the emoji', () => {
  it('have a name in every language, in the groups Hoot shows', () => {
    expect(emoji.languages).toEqual(LANGUAGES)
    expect(Object.keys(emoji.groups)).toEqual(EMOJI_GROUPS)
    const rows = Object.values(emoji.groups).flat()
    expect(rows.length).toBeGreaterThan(1_900)
    expect(new Set(rows.map(([each]) => each)).size).toBe(rows.length)
    for (const row of rows) {
      expect(row).toHaveLength(1 + LANGUAGES.length)
      for (const words of row.slice(1)) expect(words).toMatch(/^[^|]/)
    }
  })
})

describe('isEmoji', () => {
  it('takes one emoji, and nothing else', () => {
    for (const text of ['🚀', '❤️', '🇨🇳', '👨‍👩‍👧', '👍🏽', '1️⃣']) expect(isEmoji(text)).toBe(true)
    for (const text of ['', 'a', '1', '❤', '🚀🚀', ' 🚀', '🚀 ']) expect(isEmoji(text)).toBe(false)
  })
})

const choice = (name: string, words: string): IconChoice => ({
  icon: { kind: 'emoji', emoji: '🚀' },
  name,
  names: `|${name}|`,
  words: `|${name}|${words}|`,
})

describe('findIcons', () => {
  const choices = [
    choice('graduation cap', 'education|hat'),
    choice('astronaut', 'rocket|space'),
    choice('rocket launch', 'space'),
    choice('billed cap', 'baseball|hat'),
    choice('rocket', 'space'),
  ]
  const found = (text: string) => findIcons(choices, text).map(({ name }) => name)

  it('finds those with every word typed', () => {
    expect(found('  CAP  hat ')).toEqual(['graduation cap', 'billed cap'])
    expect(found('ball cap')).toEqual(['billed cap'])
    expect(found('dog')).toEqual([])
    expect(found(' ')).toEqual(choices.map(({ name }) => name))
  })

  it('has the closest first', () => {
    expect(found('rocket')).toEqual(['rocket', 'rocket launch', 'astronaut'])
    expect(found('rocket l')).toEqual(['rocket launch'])
    expect(found('ed')).toEqual(['graduation cap', 'billed cap'])
  })

  it('finds Hoot’s own by their names in the language shown and in English', async () => {
    await setLanguage('zh-CN')
    const own = ownIcons(messages(), 'red')
    const folder = { kind: 'icon', name: 'folder', color: 'red' }
    expect(findIcons(own, '文件').map(({ icon }) => icon)).toEqual([folder])
    expect(findIcons(own, 'fold').map(({ icon }) => icon)).toEqual([folder])
    expect(findIcons(own, '')).toHaveLength(30)
  })
})

/** Where an arrow key goes from a cell of two groups in rows of 3: 0 1 2 / 3 4, then 5 6 7 / 8. */
const from = (at: number, key: string) => cellTo(`Arrow${key}`, at, [5, 4], 3)

describe('cellTo', () => {
  it('goes along the rows, and stops at the ends', () => {
    expect(from(2, 'Right')).toBe(3)
    expect(from(5, 'Left')).toBe(4)
    expect(from(0, 'Left')).toBe(0)
    expect(from(8, 'Right')).toBe(8)
  })

  it('goes up and down in the same column, also from group to group', () => {
    expect(from(1, 'Down')).toBe(4)
    expect(from(4, 'Down')).toBe(6)
    expect(from(6, 'Up')).toBe(4)
    expect(from(3, 'Up')).toBe(0)
  })

  it('takes the last cell of a shorter row, and leaves the cells at the top alone', () => {
    expect(from(2, 'Down')).toBe(4)
    expect(from(7, 'Down')).toBe(8)
    expect(from(7, 'Up')).toBe(4)
    expect(from(8, 'Down')).toBe(8)
    expect(from(1, 'Up')).toBe(-1)
  })

  it('passes over groups without cells', () => {
    expect(cellTo('ArrowDown', 0, [1, 0, 2], 3)).toBe(1)
  })
})

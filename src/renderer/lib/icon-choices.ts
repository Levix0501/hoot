import { currentLanguage, type Messages } from '../../shared/i18n/messages'
import {
  isEmoji,
  PROJECT_ICONS,
  type ProjectIcon,
  type ProjectIconColor,
} from '../../shared/project-icons'
import { searchable } from '../../shared/search'

/** An icon a project can show by, as it is offered. */
export interface IconChoice {
  icon: ProjectIcon
  /** What it is called, in the language the interface shows in. */
  name: string
  /** What a search looks in: what it is called there and in English, each between `|`. */
  names: string
  /** The same, and the other words that find it. */
  words: string
}

/** Hoot's own icons, in a color. */
export function ownIcons({ projects }: Messages, color: ProjectIconColor): IconChoice[] {
  return PROJECT_ICONS.map((name) => {
    const called = projects.icon.names[name]
    const names = searchable(`|${called}|${name}|`)
    return { icon: { kind: 'icon', name, color }, name: called, names, words: names }
  })
}

/** The groups Unicode puts emoji in, in its order. */
export const EMOJI_GROUPS = [
  'smileys',
  'people',
  'nature',
  'food',
  'travel',
  'activities',
  'objects',
  'symbols',
  'flags',
] as const

export type EmojiGroup = (typeof EMOJI_GROUPS)[number]

/** The fonts that draw emoji, each system's own. */
export const EMOJI_FONT = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'"

/** The size emoji are drawn at to see whether they can be, in pixels. */
const TRIAL = 8

/**
 * Tells which emoji the system can draw: its font may be older than an
 * emoji, and Windows's has no flags of countries. In the interface's own
 * font, those it can are all as wide as one another. One of another width is
 * looked at: what is drawn for want of it is a box or letters, in the text's
 * color, or the emoji it is made of, side by side.
 */
function drawableEmoji(): (emoji: string) => boolean {
  const canvas = document.createElement('canvas')
  canvas.width = TRIAL
  canvas.height = TRIAL
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return () => true
  context.textBaseline = 'top'
  const widthIn = (font: string, emoji: string) => {
    context.font = `${TRIAL}px ${font}`
    return context.measureText(emoji).width
  }
  const drawnIn = (color: string, emoji: string) => {
    context.clearRect(0, 0, TRIAL, TRIAL)
    context.fillStyle = color
    context.fillText(emoji, 0, 0)
    return context.getImageData(0, 0, TRIAL, TRIAL).data.join()
  }
  const { fontFamily } = getComputedStyle(document.body)
  const usual = widthIn(fontFamily, '😀')
  return (emoji) =>
    widthIn(fontFamily, emoji) === usual ||
    (widthIn(EMOJI_FONT, emoji) < 1.5 * widthIn(EMOJI_FONT, '😀') &&
      drawnIn('#00f', emoji) === drawnIn('#f00', emoji))
}

/** What an emoji is called, the first of the words the data has for it in a language. */
const nameAmong = (words: string): string => words.split('|', 1)[0]!

/** The emoji, in their groups, but for those the system cannot draw. */
export async function loadEmoji(): Promise<Record<EmojiGroup, IconChoice[]>> {
  const { default: data } = await import('./emoji/emoji.json')
  const column = 1 + data.languages.indexOf(currentLanguage())
  const canDraw = drawableEmoji()
  const inGroup = (group: EmojiGroup) =>
    data.groups[group].flatMap((row): IconChoice[] => {
      const emoji = row[0]!
      if (!isEmoji(emoji) || !canDraw(emoji)) return []
      const words = row[column]!
      const inEnglish = row[1]!
      return [
        {
          icon: { kind: 'emoji', emoji },
          name: nameAmong(words),
          names: searchable(`|${nameAmong(words)}|${nameAmong(inEnglish)}|`),
          words: searchable(`|${words}|${inEnglish}|`),
        },
      ]
    })
  return Object.fromEntries(EMOJI_GROUPS.map((group) => [group, inGroup(group)])) as Record<
    EmojiGroup,
    IconChoice[]
  >
}

/**
 * Those of `choices` a search finds, with every word of `text` in theirs,
 * the closest first: called just that, called something that starts so, with
 * words that start so, and then the others.
 */
export function findIcons(choices: readonly IconChoice[], text: string): IconChoice[] {
  const typed = searchable(text.trim()).split(/\s+/)
  const called = `|${typed.join(' ')}`
  const fits: ((choice: IconChoice) => boolean)[] = [
    ({ names }) => names.includes(`${called}|`),
    ({ names }) => names.includes(called),
    ({ words }) => typed.every((word) => words.includes(`|${word}`)),
    ({ words }) => typed.every((word) => words.includes(word)),
  ]
  return [...new Set(fits.flatMap((fit) => choices.filter(fit)))]
}

/**
 * The cell an arrow key goes to from the cell `at`, where groups of `sizes`
 * cells lie one below another, each in rows of `columns`; -1 for what is
 * above them all.
 */
export function cellTo(key: string, at: number, sizes: readonly number[], columns: number): number {
  /** The first cell of each row, and past the last one's end. */
  const rows: number[] = []
  let end = 0
  for (const size of sizes) {
    for (let first = end; first < end + size; first += columns) rows.push(first)
    end += size
  }
  if (key === 'ArrowLeft') return Math.max(at - 1, 0)
  if (key === 'ArrowRight') return Math.min(at + 1, end - 1)
  const from = rows.findLastIndex((first) => first <= at)
  const to = key === 'ArrowDown' ? from + 1 : from - 1
  if (to < 0) return -1
  if (to === rows.length) return at
  return Math.min(rows[to]! + at - rows[from]!, (rows[to + 1] ?? end) - 1)
}

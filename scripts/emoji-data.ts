/**
 * Writes the emoji Hoot offers for a project's icon,
 * src/renderer/lib/emoji/emoji.json: Unicode's, in its groups and its order,
 * each with its name and the words that find it in every language of Hoot's,
 * from Unicode's CLDR; an emoji a line. An emoji that comes in several skin
 * tones is there once, without one. Unicode's license goes beside them.
 *
 *   node scripts/emoji-data.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Language } from '../src/shared/i18n/languages'

const folder = path.join(import.meta.dirname, '../src/renderer/lib/emoji')

const EMOJI = 'https://www.unicode.org/Public/emoji/latest/emoji-test.txt'
const CLDR = 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json'
const LICENSE = 'https://www.unicode.org/license.txt'

/** What Hoot calls Unicode's groups; the parts emoji are made of, such as skin tones, are left out. */
const GROUPS: Record<string, string> = {
  'Smileys & Emotion': 'smileys',
  'People & Body': 'people',
  'Animals & Nature': 'nature',
  'Food & Drink': 'food',
  'Travel & Places': 'travel',
  Activities: 'activities',
  Objects: 'objects',
  Symbols: 'symbols',
  Flags: 'flags',
}

/** What CLDR calls each language of Hoot's, English first: it is there for what another has no words for. */
const LOCALES: Record<Language, string> = {
  en: 'en',
  de: 'de',
  es: 'es',
  fr: 'fr',
  it: 'it',
  'pt-BR': 'pt',
  ru: 'ru',
  tr: 'tr',
  'zh-CN': 'zh',
  'zh-TW': 'zh-Hant',
  ja: 'ja',
  ko: 'ko',
}

/** An emoji's name, and the words that find it. */
type Annotation = { tts?: string[]; default?: string[] }
type Annotations = Record<string, Annotation>

async function read(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`)
  return response.text()
}

/** What CLDR calls emoji in a language, by the emoji without their variation selectors. */
async function annotationsIn(locale: string): Promise<Annotations> {
  const [own, derived] = await Promise.all([
    read(`${CLDR}/cldr-annotations-full/annotations/${locale}/annotations.json`),
    read(`${CLDR}/cldr-annotations-derived-full/annotationsDerived/${locale}/annotations.json`),
  ])
  return {
    ...(JSON.parse(derived) as { annotationsDerived: { annotations: Annotations } })
      .annotationsDerived.annotations,
    ...(JSON.parse(own) as { annotations: { annotations: Annotations } }).annotations.annotations,
  }
}

/** The emoji of each group, each once, whatever skin tones it comes in. */
function groupsOf(list: string): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  let group: string[] | undefined
  for (const line of list.split('\n')) {
    const heading = /^# group: (.+)$/.exec(line)
    if (heading) {
      const name = GROUPS[heading[1]!]
      group = name === undefined ? undefined : []
      if (name !== undefined) groups.set(name, group!)
    }
    const emoji = /; fully-qualified\s+# (\S+)/.exec(line)?.[1]
    if (emoji !== undefined && !/\p{Emoji_Modifier}/u.test(emoji)) group?.push(emoji)
  }
  return groups
}

const groups = groupsOf(await read(EMOJI))
if (groups.size !== Object.keys(GROUPS).length) throw new Error('Unicode has other groups now.')
const annotations = await Promise.all(Object.values(LOCALES).map(annotationsIn))

/** An emoji's name in a language, then the other words that find it, apart by `|`; its English ones for want of any. */
function words(emoji: string, names: Annotations): string {
  const key = emoji.replaceAll('\uFE0F', '')
  const { tts, default: others = [] } = names[key] ?? annotations[0]![key] ?? {}
  const name = tts?.[0]
  if (name === undefined) throw new Error(`CLDR has no name for ${emoji}.`)
  return [...new Set([name, ...others])].join('|')
}

const lines = ['{', `  "languages": ${JSON.stringify(Object.keys(LOCALES))},`, '  "groups": {']
const entries = [...groups]
entries.forEach(([name, emoji], index) => {
  lines.push(`    ${JSON.stringify(name)}: [`)
  emoji.forEach((each, at) => {
    const row = [each, ...annotations.map((names) => words(each, names))]
    lines.push(`      ${JSON.stringify(row)}${at === emoji.length - 1 ? '' : ','}`)
  })
  lines.push(`    ]${index === entries.length - 1 ? '' : ','}`)
})
lines.push('  }', '}', '')
fs.writeFileSync(path.join(folder, 'emoji.json'), lines.join('\n'))
fs.writeFileSync(path.join(folder, 'LICENSE'), await read(LICENSE))
console.log(`${entries.flatMap(([, emoji]) => emoji).length} emoji written.`)

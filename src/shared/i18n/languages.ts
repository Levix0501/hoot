/**
 * The languages Hoot's interface comes in, by their BCP 47 tags, each under
 * its own name for itself, which the settings show in every language. To add
 * one, add it here, and its messages to `set-language.ts` and
 * `all-messages.ts`.
 */
export const LANGUAGE_NAMES = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  tr: 'Türkçe',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
} as const

export type Language = keyof typeof LANGUAGE_NAMES

export const LANGUAGES = Object.keys(LANGUAGE_NAMES) as Language[]

/** The language of what has no other, and of what is not the interface: Hoot's logs and command line. */
export const DEFAULT_LANGUAGE: Language = 'en'

/** The language picked in the settings: the system's, or one of Hoot's whatever the system's is. */
export const LANGUAGE_CHOICES = ['system', ...LANGUAGES] as const

export type LanguageChoice = 'system' | Language

/** The language until another one is picked: the system's. */
export const DEFAULT_LANGUAGE_CHOICE: LanguageChoice = 'system'

export function isLanguageChoice(value: unknown): value is LanguageChoice {
  return typeof value === 'string' && (LANGUAGE_CHOICES as readonly string[]).includes(value)
}

/** The language picked in the settings, and the one it puts the interface in. */
export interface LanguageState {
  choice: LanguageChoice
  language: Language
}

/** Where Chinese is written in Traditional characters, unless a tag says otherwise. */
const TRADITIONAL_CHINESE_REGIONS = new Set(['tw', 'hk', 'mo'])

/**
 * What the people of a tag such as `pt-PT` or `zh_TW` read: its language,
 * whatever its region, and for Chinese, the one written in two ways, its
 * characters. The phone app reads tags too, and its JavaScript engine has no
 * `Intl.Locale`.
 */
function readIn(tag: string): string {
  const [language = '', ...subtags] = tag.toLowerCase().split(/[-_]/)
  if (language !== 'zh') return language
  const traditional =
    subtags.includes('hant') ||
    (!subtags.includes('hans') && subtags.some((part) => TRADITIONAL_CHINESE_REGIONS.has(part)))
  return traditional ? 'zh-hant' : 'zh-hans'
}

/**
 * The language the interface shows in: the one picked, or for the system's,
 * the first of the `preferred` ones, the most preferred first, that Hoot
 * comes in; English when it comes in none.
 */
export function languageFor(choice: LanguageChoice, preferred: readonly string[]): Language {
  if (choice !== 'system') return choice
  for (const wanted of preferred.map(readIn)) {
    const language = LANGUAGES.find((candidate) => readIn(candidate) === wanted)
    if (language !== undefined) return language
  }
  return DEFAULT_LANGUAGE
}

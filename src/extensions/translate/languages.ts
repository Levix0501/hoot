import type { Language } from '../../shared/i18n/languages'

/** The languages pages are translated into, by their BCP 47 tags. */
export const TARGETS = [
  'en',
  'zh-Hans',
  'zh-Hant',
  'ja',
  'ko',
  'es',
  'fr',
  'de',
  'it',
  'pt-BR',
  'pt-PT',
  'ru',
  'tr',
  'ar',
  'bn',
  'cs',
  'da',
  'el',
  'fa',
  'fi',
  'he',
  'hi',
  'hu',
  'id',
  'ms',
  'nb',
  'nl',
  'pl',
  'ro',
  'sv',
  'th',
  'uk',
  'vi',
] as const

export type Target = (typeof TARGETS)[number]

export function isTarget(value: unknown): value is Target {
  return (TARGETS as readonly unknown[]).includes(value)
}

/** The language pages are translated into until another is picked: the one Hoot shows in. */
export function targetFor(language: Language): Target {
  if (language === 'zh-CN') return 'zh-Hans'
  if (language === 'zh-TW') return 'zh-Hant'
  return language
}

const nameIn = (tag: string, language: string): string =>
  new Intl.DisplayNames([language], { type: 'language' }).of(tag) ?? tag

/** A language's name for itself, as the start of a line: `Français`. */
export function ownName(target: Target): string {
  const [first = '', ...rest] = nameIn(target, target)
  return first.toLocaleUpperCase(target) + rest.join('')
}

/** A language's name in English, as a model is told it: `Simplified Chinese`. */
export function englishName(target: Target): string {
  return nameIn(target, 'en')
}

/** Characters that are written one way in Simplified Chinese and another in Traditional, in the same order. */
const SIMPLIFIED =
  /[这们说来对时个会为国学过还没发开关见让从车长门问间东马书业两乐买乱争云亚产亲亿仅]/g
const TRADITIONAL =
  /[這們說來對時個會為國學過還沒發開關見讓從車長門問間東馬書業兩樂買亂爭雲亞產親億僅]/g

const count = (text: string, characters: RegExp): number => text.match(characters)?.length ?? 0

/** The characters of Chinese, without the letters that Japanese and Korean have beside them. */
const CHINESE =
  /^[^\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]*\p{sc=Han}[^\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]*$/u

/** What is written in the languages whose way of writing is none of Unicode's scripts by name. */
const EAST_ASIAN: Readonly<Record<string, RegExp>> = {
  Hans: CHINESE,
  Hant: CHINESE,
  Jpan: /[\p{sc=Hira}\p{sc=Kana}\p{sc=Han}]/u,
  Kore: /\p{sc=Hang}/u,
}

/** Whether a text has letters that a language is written with, by its tag. */
export function isWrittenAs(text: string, language: string): boolean {
  try {
    const { script = '' } = new Intl.Locale(language).maximize()
    return (EAST_ASIAN[script] ?? new RegExp(`\\p{sc=${script}}`, 'u')).test(text)
  } catch {
    // What a page has for the tag of its language may be none.
    return false
  }
}

/** What Chromium takes a text for; `null` when it is not sure, as it never is of a few words. */
export async function languageOf(text: string): Promise<string | null> {
  const { isReliable, languages } = await chrome.i18n.detectLanguage(text)
  return isReliable ? (languages[0]?.language ?? null) : null
}

/** The codes Chromium's language detection has for languages that go by others here. */
const DETECTED: Readonly<Record<string, string>> = { iw: 'he', no: 'nb', in: 'id' }

/**
 * Whether `text`, which Chromium takes for `detected`, is in `target`
 * already. It does not tell the two ways Chinese is written apart.
 */
export function isIn(text: string, detected: string, target: Target): boolean {
  const [language = ''] = detected.toLowerCase().split('-')
  if ((DETECTED[language] ?? language) !== target.split('-')[0]) return false
  if (language !== 'zh') return true
  const [simplified, traditional] = [count(text, SIMPLIFIED), count(text, TRADITIONAL)]
  return target === 'zh-Hans' ? traditional <= simplified : simplified <= traditional
}

/**
 * Whether a text that may be a few words is in another language than `target`. Its letters tell
 * first; then the languages of itself, of the passage it is in and of the page, as far as those
 * are known (`told`).
 */
export function isForeign(
  text: string,
  passage: string,
  told: ReadonlyArray<string | null>,
  target: Target,
): boolean {
  if (!isWrittenAs(text, target)) return true
  // What is around it may be in a language that has none of its letters.
  const language = told.find((one) => one !== null && isWrittenAs(text, one))
  // Latin letters are those of many languages, others of few.
  const isOfMany = /\p{sc=Latin}/u.test(text)
  return !isIn(passage, language ?? (isOfMany ? '' : target), target)
}

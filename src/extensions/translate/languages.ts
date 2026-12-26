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

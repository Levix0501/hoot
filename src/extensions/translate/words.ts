import type { Language } from '../../shared/i18n/languages'
import de from './_locales/de/messages.json'
import en from './_locales/en/messages.json'
import es from './_locales/es/messages.json'
import fr from './_locales/fr/messages.json'
import it from './_locales/it/messages.json'
import ja from './_locales/ja/messages.json'
import ko from './_locales/ko/messages.json'
import ptBR from './_locales/pt_BR/messages.json'
import ru from './_locales/ru/messages.json'
import tr from './_locales/tr/messages.json'
import zhCN from './_locales/zh_CN/messages.json'
import zhTW from './_locales/zh_TW/messages.json'

/** What the extension says, in one language. */
export type Words = Record<keyof typeof en, string>

/**
 * Its texts, from the files Chromium reads its name from. `chrome.i18n` has
 * them in the system's language, which need not be the one Hoot shows in.
 */
const MESSAGES: Record<Language, typeof en> = {
  en,
  de,
  es,
  fr,
  it,
  'pt-BR': ptBR,
  ru,
  tr,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  ja,
  ko,
}

/** What the extension says in the language Hoot shows in. */
export function wordsIn(language: Language): Words {
  return Object.fromEntries(
    Object.entries(MESSAGES[language]).map(([key, { message }]) => [key, message]),
  ) as Words
}

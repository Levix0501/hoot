import { de } from './de'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'
import { it } from './it'
import { ja } from './ja'
import { ko } from './ko'
import type { Language } from './languages'
import type { Messages } from './messages'
import { ptBR } from './pt-br'
import { ru } from './ru'
import { tr } from './tr'
import { zhCN } from './zh-cn'
import { zhTW } from './zh-tw'

/**
 * The messages of every language, there from the start, for Electron's main
 * process: it may have something to say before anything could have loaded,
 * such as why it cannot open its database. A page loads the one language it
 * shows in instead (see `setLanguage`).
 */
export const ALL_MESSAGES: Readonly<Record<Language, Messages>> = {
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

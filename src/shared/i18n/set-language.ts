import { en } from './en'
import type { Language } from './languages'
import { showMessages, type Messages } from './messages'

/** The messages of each language, which load when the interface is put in it: only English is there already. */
const LOAD: Readonly<Record<Language, () => Messages | Promise<Messages>>> = {
  en: () => en,
  de: async () => (await import('./de')).de,
  es: async () => (await import('./es')).es,
  fr: async () => (await import('./fr')).fr,
  it: async () => (await import('./it')).it,
  'pt-BR': async () => (await import('./pt-br')).ptBR,
  ru: async () => (await import('./ru')).ru,
  tr: async () => (await import('./tr')).tr,
  'zh-CN': async () => (await import('./zh-cn')).zhCN,
  'zh-TW': async () => (await import('./zh-tw')).zhTW,
  ja: async () => (await import('./ja')).ja,
  ko: async () => (await import('./ko')).ko,
}

/** The language asked for last. */
let wanted: Language | null = null

/**
 * Puts a page, or the phone app, in a language, once its messages have
 * loaded; it stays in the one it was in if they cannot. Each process has a
 * language of its own: the main process has the messages of them all at hand
 * (see `ALL_MESSAGES`), and those without an interface, such as `hoot`'s,
 * stay in English and hold no other. No module may wait for this as it
 * loads, with an `await` of its own at the top: in a build, a language's
 * messages import from the script that loads them, and would wait for it in
 * turn.
 */
export async function setLanguage(language: Language): Promise<void> {
  wanted = language
  try {
    const loaded = await LOAD[language]()
    // Unless another was picked while they loaded.
    if (wanted === language) showMessages(language, loaded)
  } catch (error) {
    console.error(`Could not load the messages in ${language}:`, error)
  }
}

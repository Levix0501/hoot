import { en } from './en'
import { DEFAULT_LANGUAGE, type Language } from './languages'

/**
 * Everything the interface says, in one language, by where it says it. The
 * English messages are the ones to go by: every other language has the same,
 * which the type checker sees to. A message is a text, or a function of what
 * it names or counts, so that each language can put it in its own order.
 */
export type Messages = typeof en

let current: { language: Language; messages: Messages } = {
  language: DEFAULT_LANGUAGE,
  messages: en,
}
const listeners = new Set<() => void>()

/** The language the interface shows in. */
export function currentLanguage(): Language {
  return current.language
}

/**
 * The messages in the language the interface shows in. Read them when they
 * are shown, not as a module loads, when the language is not known yet, nor
 * will be the one picked later. A React component takes them from
 * `useMessages`, which draws it again in a language picked meanwhile.
 */
export function messages(): Messages {
  return current.messages
}

/**
 * Has `messages` give those of a language from now on, for who has them at
 * hand: `setLanguage`, which loads them, and the main process.
 */
export function showMessages(language: Language, shown: Messages): void {
  if (language === current.language) return
  current = { language, messages: shown }
  for (const listener of listeners) listener()
}

export function onLanguageChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

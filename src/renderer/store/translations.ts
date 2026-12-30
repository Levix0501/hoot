import { create } from 'zustand'
import type { ThoughtTranslation } from '../../shared/chat-view'
import type { Language } from '../../shared/i18n/languages'
import { messages } from '../../shared/i18n/messages'
import { api } from '../lib/api'
import { toast } from '../lib/toast'
import { useChatViews } from './chat-view-store'
import { useLanguageStore } from './language-store'

/** A thought that the user had translated: on its way, or there, and whether it shows in place of the thought. */
export type Translation =
  | { state: 'asked' }
  | ({ state: 'there'; shows: boolean } & ThoughtTranslation)

/** The translations of a session's thoughts, by the language each is in and the thought. */
type Translations = Readonly<Record<string, Translation>>

const keyOf = (language: Language, thought: string) => `${language}\n${thought}`

/** The translations there are, by session, until its chat goes. */
const useTranslations = create<Readonly<Record<string, Translations>>>()(() => ({}))

function change(sessionId: string, key: string, translation: Translation | undefined): void {
  useTranslations.setState((state) => {
    const { [key]: _before, ...others } = state[sessionId] ?? {}
    return { [sessionId]: translation === undefined ? others : { ...others, [key]: translation } }
  })
}

/** The translation of what a session's agent thought into the language of the interface, if there is one. */
export function useTranslation(sessionId: string, thought: string): Translation | undefined {
  const language = useLanguageStore((state) => state.language)
  return useTranslations((state) => state[sessionId]?.[keyOf(language, thought)])
}

/** Has what a session's agent thought translated, which then shows in its place; a toast says where that fails. */
export async function translateThought(sessionId: string, thought: string): Promise<void> {
  const key = keyOf(useLanguageStore.getState().language, thought)
  if (useTranslations.getState()[sessionId]?.[key] !== undefined) return
  change(sessionId, key, { state: 'asked' })
  const result = await api
    .translateThought(sessionId, thought)
    .catch((error: unknown) => ({ ok: false as const, message: String(error) }))
  // Not once the chat is gone.
  if (useTranslations.getState()[sessionId] === undefined) return
  change(sessionId, key, result.ok ? { state: 'there', shows: true, ...result.value } : undefined)
  if (!result.ok) {
    toast.error(messages().chatView.translation.couldNot, { description: result.message })
  }
}

/** Shows the translation of a thought, or what the agent wrote. */
export function showTranslation(sessionId: string, thought: string, shows: boolean): void {
  const key = keyOf(useLanguageStore.getState().language, thought)
  const translation = useTranslations.getState()[sessionId]?.[key]
  if (translation?.state === 'there') change(sessionId, key, { ...translation, shows })
}

useChatViews.subscribe(({ views }) => {
  const translations = useTranslations.getState()
  const left = Object.entries(translations).filter(([id]) => views[id] !== undefined)
  if (left.length < Object.keys(translations).length) {
    useTranslations.setState(Object.fromEntries(left), true)
  }
})

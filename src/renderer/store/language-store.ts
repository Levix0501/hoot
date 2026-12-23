import { create } from 'zustand'
import {
  DEFAULT_LANGUAGE,
  DEFAULT_LANGUAGE_CHOICE,
  type LanguageChoice,
  type LanguageState,
} from '../../shared/i18n/languages'
import { currentLanguage } from '../../shared/i18n/messages'
import { setLanguage } from '../../shared/i18n/set-language'
import { api } from '../lib/api'

interface LanguageStoreState extends LanguageState {
  /** Puts the page in the language picked, which it follows. Runs before the page first draws. */
  initialize(): Promise<void>
  /** Picks a language, which applies at once and is saved for the next start. */
  pick(choice: LanguageChoice): void
}

/** The language the page shows in, and the one picked in the settings, which it comes from. */
export const useLanguageStore = create<LanguageStoreState>((set) => {
  const show = async (state: LanguageState) => {
    set(state)
    await setLanguage(state.language)
    // The page's language also tells its fonts apart, as Chinese and Japanese
    // draw the same characters differently, and screen readers.
    document.documentElement.lang = currentLanguage()
  }
  return {
    choice: DEFAULT_LANGUAGE_CHOICE,
    language: DEFAULT_LANGUAGE,

    async initialize() {
      api.onLanguageChanged((state) => void show(state))
      await show(await api.getLanguage())
    },

    pick(choice) {
      set({ choice })
      api.setLanguage(choice)
    },
  }
})

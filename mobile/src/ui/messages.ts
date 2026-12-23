import { getLocales, useLocales, type Locale } from 'expo-localization'
import { useEffect, useSyncExternalStore } from 'react'
import { languageFor } from '../../../src/shared/i18n/languages'
import { messages, onLanguageChanged, type Messages } from '../../../src/shared/i18n/messages'
import { setLanguage } from '../../../src/shared/i18n/set-language'

/**
 * Shows the app in the phone's language, or in the one picked for Hoot in
 * the phone's settings, which comes first among the user's: the first of
 * them that Hoot comes in.
 */
function follow(locales: readonly Locale[]): void {
  void setLanguage(
    languageFor(
      'system',
      locales.map((locale) => locale.languageTag),
    ),
  )
}

// Before anything is shown: the messages are in the app's one script, so none have to be fetched.
follow(getLocales())

/** Keeps up with the phone's language, for the root: Android changes it while the app runs. */
export function useSystemLanguage(): void {
  const locales = useLocales()
  useEffect(() => follow(locales), [locales])
}

/** The messages in the language the app shows in, for a component, which shows another one too. */
export function useMessages(): Messages {
  return useSyncExternalStore(onLanguageChanged, messages)
}

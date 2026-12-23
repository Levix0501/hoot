import { createElement, Fragment, useSyncExternalStore, type ReactNode } from 'react'
import { messages, onLanguageChanged, type Messages } from '../../shared/i18n/messages'

/** The messages in the language the page shows in, for a component, which is drawn again when that changes. */
export function useMessages(): Messages {
  return useSyncExternalStore(onLanguageChanged, messages)
}

/** A message that holds elements among its text (see `parts`), to show in an element. */
export function rich(message: readonly ReactNode[]): ReactNode {
  return createElement(Fragment, null, ...message)
}

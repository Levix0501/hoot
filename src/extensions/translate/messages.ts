import type { Paragraphs } from './question'
import type { Settings } from './settings'
import type { Words } from './words'

/** What the popup asks of the service worker: a tab's page translated, or as it was. */
export interface TurnRequest {
  tabId: number
  on: boolean
}

/** What a page is asked: whether it is translated, to be from now on, or to be as it was. */
export type PageRequest =
  | { kind: 'state' }
  | { kind: 'translate'; settings: PageSettings }
  | { kind: 'restore' }

/** What a page is translated with. */
export interface PageSettings extends Settings {
  words: Words
}

/** The name of the connection a page asks for translations through. */
export const TRANSLATIONS = 'translations'

/** Paragraphs a page wants translated, by an id of the page's own. */
export interface PageQuestion extends Paragraphs {
  id: number
  agentId: string | null
}

/**
 * What a page hears of what it asked: the translations there are since it
 * last heard, by the places of their paragraphs, and whether that was all,
 * or why there are none.
 */
export type PageAnswer =
  | { id: number; translations: Array<[place: number, translation: string]>; done: boolean }
  | { id: number; failed: string }

/** Whether the page of a tab is translated; `null` for one that was not yet, which has no script for it. */
export async function pageState(tabId: number): Promise<boolean | null> {
  try {
    return await chrome.tabs.sendMessage<PageRequest, boolean>(tabId, { kind: 'state' })
  } catch {
    return null
  }
}

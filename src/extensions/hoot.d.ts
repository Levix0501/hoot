/**
 * What Hoot gives the extensions that come with it, beside what Chrome has:
 * the user's agents and the language it shows in (see `ExtensionAgents`).
 */
declare namespace chrome.hoot {
  type Agent = import('../shared/browser-extensions').ExtensionAgent
  type Language = import('../shared/i18n/languages').Language

  /** The agents that can be asked, in the order Hoot lists them. */
  export function getAgents(): Promise<Agent[]>

  /**
   * Puts a text to an agent as it is, and gives what it answers, over which it thinks as little
   * as it can, as somebody waits for it. The id is the extension's own for it.
   */
  export function ask(question: { id: string; agentId: string; text: string }): Promise<string>

  /** Stops a question, which fails then. */
  export function stopAsking(id: string): Promise<void>

  /** What an agent has written so far of its answer to a question. */
  export const onAnswering: chrome.events.Event<(answer: { id: string; text: string }) => void>

  export function getLanguage(): Promise<Language>

  export const onLanguageChanged: chrome.events.Event<(language: Language) => void>
}

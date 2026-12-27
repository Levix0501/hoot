import type { ExtensionAgent } from '../../shared/browser-extensions'
import { isTarget, targetFor, type Target } from './languages'

/** What the user picks in the popup. */
export interface Settings {
  /** The language pages are translated into. */
  target: Target
  /** The agent that translates them; `null` until one is picked. */
  agentId: string | null
  /** Whether a button shows beside what the user selects in a page, which translates it. */
  selection: boolean
}

export async function getSettings(): Promise<Settings> {
  const [{ target, agentId, selection }, language] = await Promise.all([
    chrome.storage.local.get<Record<keyof Settings, unknown>>(['target', 'agentId', 'selection']),
    chrome.hoot.getLanguage(),
  ])
  return {
    target: isTarget(target) ? target : targetFor(language),
    agentId: typeof agentId === 'string' ? agentId : null,
    selection: selection !== false,
  }
}

export function changeSettings(changes: Partial<Settings>): Promise<void> {
  return chrome.storage.local.set(changes)
}

/**
 * The agent that translates: the one picked, or while there is none, or it
 * cannot be asked any more, the one new sessions start with.
 */
export function agentFor(
  agents: readonly ExtensionAgent[],
  agentId: string | null,
): ExtensionAgent | undefined {
  return (
    agents.find(({ id }) => id === agentId) ??
    agents.find(({ isDefault }) => isDefault) ??
    agents[0]
  )
}

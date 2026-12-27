/**
 * The page that opens from the translating extension's button: the language
 * pages are translated into, the agent that does it, whether what is selected
 * is too, and the button that translates the page of the tab, or puts it back.
 */
import type { ExtensionAgent } from '../../shared/browser-extensions'
import { ownName, TARGETS, type Target } from './languages'
import { pageState, type TurnRequest } from './messages'
import { agentFor, changeSettings, getSettings } from './settings'
import { wordsIn } from './words'

const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const target = element<HTMLSelectElement>('target')
const agent = element<HTMLSelectElement>('agent')
const selection = element<HTMLInputElement>('selection')
const turn = element<HTMLButtonElement>('turn')

function fill(select: HTMLSelectElement, options: Array<[value: string, label: string]>): void {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)))
}

/** An agent's name with that of its harness, which another agent of the same name may run in too. */
function labelOf({ name, harness }: ExtensionAgent): string {
  return name === harness ? name : `${harness} · ${name}`
}

async function start(): Promise<void> {
  const [language, settings, [tab]] = await Promise.all([
    chrome.hoot.getLanguage(),
    getSettings(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ])
  const words = wordsIn(language)
  document.documentElement.lang = language
  element('to').textContent = words.to
  element('by').textContent = words.agent
  element('selecting').textContent = words.selection
  selection.checked = settings.selection
  selection.addEventListener('change', () => {
    void changeSettings({ selection: selection.checked })
  })
  fill(
    target,
    TARGETS.map((one) => [one, ownName(one)]),
  )
  target.value = settings.target

  // The extension is told of addresses only where it may have a script.
  const tabId = tab?.url === undefined ? undefined : tab.id
  const on = tabId !== undefined && (await pageState(tabId)) === true
  turn.textContent = on ? words.showOriginal : words.translate
  turn.disabled = tabId === undefined

  const turnPage = async (next: boolean): Promise<void> => {
    if (tabId !== undefined) {
      await chrome.runtime.sendMessage<TurnRequest>({ kind: 'turn', tabId, on: next })
    }
  }
  turn.addEventListener('click', () => {
    void turnPage(!on).finally(() => window.close())
  })
  /** A page that is translated is again, as it is set now. */
  const changed = (change: Promise<void>): void => {
    void change.then(() => (on ? turnPage(true) : undefined))
  }
  target.addEventListener('change', () => {
    changed(changeSettings({ target: target.value as Target }))
  })
  agent.addEventListener('change', () => changed(changeSettings({ agentId: agent.value })))

  const agents = await chrome.hoot.getAgents()
  const picked = agentFor(agents, settings.agentId)
  if (picked === undefined) {
    fill(agent, [['', words.noAgent]])
    // What is translated already can still be put back.
    turn.disabled ||= !on
    return
  }
  fill(
    agent,
    agents.map((one) => [one.id, labelOf(one)]),
  )
  agent.value = picked.id
  agent.disabled = false
}

void start()

/**
 * The service worker of the translating extension: it puts the script that
 * translates into the pages the user asks it for, and what that asks, or the
 * one that translates what is selected, to the agent the user picked.
 */
import {
  pageState,
  SELECTION,
  TRANSLATIONS,
  type PageAnswer,
  type PageQuestion,
  type PageRequest,
  type PageSettings,
  type SelectionAnswer,
  type SelectionQuestion,
  type TurnRequest,
  type WorkerRequest,
} from './messages'
import { questionFor, questionForSelected, translationIn, translationsIn } from './question'
import { agentFor, getSettings } from './settings'
import { wordsIn } from './words'

/** The pages the extension works in. */
const SITES = ['http://*/*', 'https://*/*']

/** How many questions of pages are answered at once, whichever they are from: each may take a process. */
const MAX_AT_ONCE = 4

/** The most of what an agent says instead of translating that a page shows, in characters. */
const MAX_REASON_LENGTH = 300

/** What pages are translated with now. */
async function pageSettings(): Promise<PageSettings> {
  const [settings, language] = await Promise.all([getSettings(), chrome.hoot.getLanguage()])
  return { ...settings, words: wordsIn(language) }
}

/** Translates the page of a tab from now on, as it is set, or puts it back as it was. */
async function turnPage({ tabId, on }: TurnRequest): Promise<void> {
  const tell = (request: PageRequest) => chrome.tabs.sendMessage<PageRequest>(tabId, request)
  const state = await pageState(tabId)
  if (!on) {
    if (state !== null) await tell({ kind: 'restore' })
    return
  }
  const settings = await pageSettings()
  if (state === null) {
    const target = { tabId }
    await chrome.scripting.insertCSS({ target, files: ['page.css'] })
    await chrome.scripting.executeScript({ target, files: ['page.js'] })
  }
  await tell({ kind: 'translate', settings })
}

/** The page cannot have a script, such as one that did not load, or the tab closed. */
const report = (error: unknown): void => console.warn(error)

chrome.runtime.onMessage.addListener((request: WorkerRequest, _sender, answer) => {
  if (request.kind === 'settings') {
    pageSettings().then(answer, report)
    // It is answered later.
    return true
  }
  turnPage(request).catch(report)
  answer()
  return false
})

/**
 * Has what is selected translated in the pages that are open as the extension is turned on, too:
 * Chromium puts the script for that only into those that load from then on.
 */
async function reachOpenPages(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: SITES })
  for (const { id } of tabs) {
    const target = { tabId: id!, allFrames: true }
    chrome.scripting.executeScript({ target, files: ['selection.js'] }).catch(report)
  }
}

async function addMenu(): Promise<void> {
  const { menu } = wordsIn(await chrome.hoot.getLanguage())
  await chrome.contextMenus.removeAll()
  chrome.contextMenus.create({
    id: 'translate',
    title: menu,
    contexts: ['all'],
    documentUrlPatterns: SITES,
  })
}

for (const started of [chrome.runtime.onInstalled, chrome.runtime.onStartup]) {
  started.addListener(() => {
    void addMenu()
    void reachOpenPages()
  })
}
chrome.hoot.onLanguageChanged.addListener(() => void addMenu())

chrome.contextMenus.onClicked.addListener((_info, tab) => {
  const tabId = tab?.id
  if (tabId === undefined) return
  pageState(tabId)
    .then((on) => turnPage({ kind: 'turn', tabId, on: on !== true }))
    .catch(report)
})

/** A question of a page's, by an id among those of every page. */
interface Asked {
  id: string
  /** The connection it came through, which ends once nobody waits for the answer. */
  page: chrome.runtime.Port
  agentId: string | null
  text: string
  /** Tells the page what an answer has for it, or as much of that as is written; `false` when that is no translation. */
  tell(answer: string, done: boolean): boolean
  fail(reason: string): void
}

/** The question for some paragraphs of a page, which hears of each once it is translated. */
function askedOfPage(page: chrome.runtime.Port, question: PageQuestion): Asked {
  const { id, texts, agentId } = question
  const say = (answer: PageAnswer) => page.postMessage(answer)
  /** The places of the paragraphs whose translations the page has. */
  const told = new Set<number>()
  return {
    id: crypto.randomUUID(),
    page,
    agentId,
    text: questionFor(question),
    tell(answer, done) {
      const translations = translationsIn(answer, texts)
      if (translations.size === 0) return false
      const fresh = [...translations].filter(([at]) => !told.has(at))
      for (const [at] of fresh) told.add(at)
      if (fresh.length > 0 || done) say({ id, translations: fresh, done })
      return true
    },
    fail: (failed) => say({ id, failed }),
  }
}

/** The question for what is selected in a page, which hears of its translation as it is written. */
function askedOfSelection(page: chrome.runtime.Port, question: SelectionQuestion): Asked {
  const { text, agentId } = question
  const say = (answer: SelectionAnswer) => page.postMessage(answer)
  return {
    id: crypto.randomUUID(),
    page,
    agentId,
    text: questionForSelected(question),
    tell(answer, done) {
      const translation = translationIn(answer, text)
      if (translation === '') return false
      say({ translation, done })
      return true
    },
    fail: (failed) => say({ failed }),
  }
}

const waiting: Asked[] = []
const asking = new Map<string, Asked>()

async function ask({ id, agentId, text, tell, fail }: Asked): Promise<void> {
  try {
    const agent = agentFor(await chrome.hoot.getAgents(), agentId)
    if (agent === undefined) {
      const words = wordsIn(await chrome.hoot.getLanguage())
      throw new Error(`${words.agent}: ${words.noAgent}`)
    }
    // The page may be gone by now.
    if (!asking.has(id)) return
    const answer = await chrome.hoot.ask({ id, agentId: agent.id, text })
    if (!asking.has(id)) return
    // What it says instead is why, such as that the user's plan is used up.
    if (!tell(answer, true)) fail(answer.trim().slice(0, MAX_REASON_LENGTH))
  } catch (error) {
    if (asking.has(id)) fail(error instanceof Error ? error.message : String(error))
  }
}

function start(asked: Asked): void {
  asking.set(asked.id, asked)
  void ask(asked).finally(() => {
    asking.delete(asked.id)
    askNext()
  })
}

function askNext(): void {
  while (asking.size < MAX_AT_ONCE) {
    const next = waiting.shift()
    if (next === undefined) return
    start(next)
  }
}

chrome.hoot.onAnswering.addListener(({ id, text }) => void asking.get(id)?.tell(text, false))

chrome.runtime.onConnect.addListener((page) => {
  if (page.name === TRANSLATIONS) {
    page.onMessage.addListener((question: PageQuestion) => {
      waiting.push(askedOfPage(page, question))
      askNext()
    })
  } else if (page.name === SELECTION) {
    // At once, whatever the pages ask: the user waits for this alone.
    page.onMessage.addListener((question: SelectionQuestion) => {
      start(askedOfSelection(page, question))
    })
  }
  // The page is as it was again, or gone, or what was selected is not looked at any more.
  page.onDisconnect.addListener(() => {
    for (const asked of waiting.filter((one) => one.page === page)) {
      waiting.splice(waiting.indexOf(asked), 1)
    }
    for (const { id } of [...asking.values()].filter((one) => one.page === page)) {
      asking.delete(id)
      void chrome.hoot.stopAsking(id)
    }
    askNext()
  })
})

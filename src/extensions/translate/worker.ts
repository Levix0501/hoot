/**
 * The service worker of the translating extension: it puts the script that
 * translates into the pages the user asks it for, and what that asks to the
 * agent the user picked.
 */
import {
  pageState,
  TRANSLATIONS,
  type PageAnswer,
  type PageQuestion,
  type PageRequest,
  type TurnRequest,
} from './messages'
import { questionFor, translationsIn } from './question'
import { agentFor, getSettings } from './settings'
import { wordsIn } from './words'

/** How many questions are answered at once, whichever pages they are from: each may take a process. */
const MAX_AT_ONCE = 4

/** The most of what an agent says instead of translating that a page shows, in characters. */
const MAX_REASON_LENGTH = 300

/** Translates the page of a tab from now on, as it is set, or puts it back as it was. */
async function turnPage({ tabId, on }: TurnRequest): Promise<void> {
  const tell = (request: PageRequest) => chrome.tabs.sendMessage<PageRequest>(tabId, request)
  const state = await pageState(tabId)
  if (!on) {
    if (state !== null) await tell({ kind: 'restore' })
    return
  }
  const [settings, language] = await Promise.all([getSettings(), chrome.hoot.getLanguage()])
  if (state === null) {
    const target = { tabId }
    await chrome.scripting.insertCSS({ target, files: ['page.css'] })
    await chrome.scripting.executeScript({ target, files: ['page.js'] })
  }
  await tell({ kind: 'translate', settings: { ...settings, words: wordsIn(language) } })
}

/** The page cannot have a script, such as one that did not load, or the tab closed. */
const report = (error: unknown): void => console.warn(error)

chrome.runtime.onMessage.addListener((request: TurnRequest, _sender, answer) => {
  turnPage(request).catch(report)
  answer()
})

async function addMenu(): Promise<void> {
  const { menu } = wordsIn(await chrome.hoot.getLanguage())
  await chrome.contextMenus.removeAll()
  chrome.contextMenus.create({
    id: 'translate',
    title: menu,
    contexts: ['all'],
    documentUrlPatterns: ['http://*/*', 'https://*/*'],
  })
}

chrome.runtime.onInstalled.addListener(() => void addMenu())
chrome.runtime.onStartup.addListener(() => void addMenu())
chrome.hoot.onLanguageChanged.addListener(() => void addMenu())

chrome.contextMenus.onClicked.addListener((_info, tab) => {
  const tabId = tab?.id
  if (tabId === undefined) return
  pageState(tabId)
    .then((on) => turnPage({ tabId, on: on !== true }))
    .catch(report)
})

/** A question of a page's, by an id among those of every page. */
interface Asked {
  id: string
  page: chrome.runtime.Port
  question: PageQuestion
  /** The places of the paragraphs whose translations the page has. */
  told: Set<number>
}

const waiting: Asked[] = []
const asking = new Map<string, Asked>()

/** Gives the page the translations in an answer, or in as much of it as there is, that it has not heard of. */
function tellTranslations({ page, question, told }: Asked, answer: string, done: boolean): void {
  const translations = [...translationsIn(answer, question.texts)].filter(([at]) => !told.has(at))
  if (translations.length === 0 && !done) return
  for (const [at] of translations) told.add(at)
  page.postMessage({ id: question.id, translations, done } satisfies PageAnswer)
}

async function ask(asked: Asked): Promise<void> {
  const { id, page, question } = asked
  try {
    const agent = agentFor(await chrome.hoot.getAgents(), question.agentId)
    if (agent === undefined) {
      const words = wordsIn(await chrome.hoot.getLanguage())
      throw new Error(`${words.agent}: ${words.noAgent}`)
    }
    // The page may be gone by now.
    if (!asking.has(id)) return
    const answer = await chrome.hoot.ask({ id, agentId: agent.id, text: questionFor(question) })
    if (!asking.has(id)) return
    // What it says instead is why, such as that the user's plan is used up.
    if (translationsIn(answer, question.texts).size === 0) {
      throw new Error(answer.trim().slice(0, MAX_REASON_LENGTH))
    }
    tellTranslations(asked, answer, true)
  } catch (error) {
    if (!asking.has(id)) return
    const failed = error instanceof Error ? error.message : String(error)
    page.postMessage({ id: question.id, failed } satisfies PageAnswer)
  }
}

function askNext(): void {
  while (asking.size < MAX_AT_ONCE) {
    const next = waiting.shift()
    if (next === undefined) return
    asking.set(next.id, next)
    void ask(next).finally(() => {
      asking.delete(next.id)
      askNext()
    })
  }
}

chrome.hoot.onAnswering.addListener(({ id, text }) => {
  const asked = asking.get(id)
  if (asked !== undefined) tellTranslations(asked, text, false)
})

chrome.runtime.onConnect.addListener((page) => {
  if (page.name !== TRANSLATIONS) return
  page.onMessage.addListener((question: PageQuestion) => {
    waiting.push({ id: crypto.randomUUID(), page, question, told: new Set() })
    askNext()
  })
  // The page is as it was again, or gone.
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

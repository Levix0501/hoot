import { z } from 'zod'
import type { ExtensionAgent } from '../../../shared/browser-extensions'
import type { Language } from '../../../shared/i18n/languages'
import { method, type ApiMethods, type TellEvent } from './extension-api'

/** The user's agents, as extensions reach them: through their harnesses, never a model's own API. */
export interface AgentsToAsk {
  /** Those that can be asked, as Hoot's own menus list them. */
  list(): Promise<ExtensionAgent[]>
  /**
   * Puts `text` to an agent as it is and gives what it answers, over which
   * it thinks as little as it can, unless `signal` stops it; `onText` hears
   * what it has written so far.
   */
  ask(
    agentId: string,
    text: string,
    signal: AbortSignal,
    onText: (written: string) => void,
  ): Promise<string>
}

/** The permission that gives an extension `chrome.hoot`: only those that come with Hoot have it. */
export const HOOT_PERMISSION = 'hoot'

/** The longest text an agent is asked, in characters. */
const MAX_TEXT_LENGTH = 200_000

/** How long an extension is told nothing of an answer after it was told how far that is. */
const TELL_PAUSE_MS = 200

const question = z.object({
  /** What `stopAsking` and `onAnswering` name it by. */
  id: z.string().min(1).max(100),
  agentId: z.string(),
  text: z.string().min(1).max(MAX_TEXT_LENGTH),
})

/**
 * What the extensions that come with Hoot have of it, `chrome.hoot`: the
 * user's agents, which answer what they are asked, and the language Hoot
 * shows in.
 */
export class ExtensionAgents {
  /** The questions being answered, by the extension that asked each, and its id for it. */
  private readonly asking = new Map<string, Map<string, AbortController>>()

  constructor(
    private readonly agents: AgentsToAsk,
    private readonly language: () => Language,
    private readonly tell: TellEvent,
  ) {}

  private async ask(
    extensionId: string,
    { id, agentId, text }: z.output<typeof question>,
  ): Promise<string> {
    const asked = this.asking.get(extensionId) ?? new Map<string, AbortController>()
    if (asked.has(id)) throw new Error(`There is a question with the id ${id} already.`)
    const stop = new AbortController()
    asked.set(id, stop)
    this.asking.set(extensionId, asked)
    let last = 0
    try {
      return await this.agents.ask(agentId, text, stop.signal, (written) => {
        const now = Date.now()
        if (now - last < TELL_PAUSE_MS) return
        last = now
        this.tell('hoot.onAnswering', () => [{ id, text: written }], extensionId)
      })
    } finally {
      asked.delete(id)
    }
  }

  /** Stops what an extension asked, which no longer runs. */
  remove(extensionId: string): void {
    for (const stop of this.asking.get(extensionId)?.values() ?? []) stop.abort()
    this.asking.delete(extensionId)
  }

  /** Hoot shows in another language now. */
  languageChanged(): void {
    this.tell('hoot.onLanguageChanged', () => [this.language()])
  }

  readonly methods: ApiMethods = {
    'hoot.getAgents': () => this.agents.list(),
    'hoot.ask': method([question], ({ extension }, [asked]) => this.ask(extension.id, asked)),
    'hoot.stopAsking': method([z.string()], ({ extension }, [id]) =>
      this.asking.get(extension.id)?.get(id)?.abort(),
    ),
    'hoot.getLanguage': () => this.language(),
  }
}

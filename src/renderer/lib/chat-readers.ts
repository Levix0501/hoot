import type {
  AskCard,
  ChatViewAsk,
  ChatViewContent,
  ChatViewItem,
  ChatViewRow,
  ChatViewTool,
} from '../../shared/chat-view'
import { claudeAskCard, claudeItems } from '../../shared/claude-conversation'
import { codexAskCard, codexItems } from '../../shared/codex-conversation'
import { deepSeekAskCard, deepSeekItems } from '../../shared/deepseek-conversation'
import { openCodeAskCard, openCodeItems } from '../../shared/opencode-conversation'
import { piItems } from '../../shared/pi-conversation'

/** What a chat view shows of what a tool tells. */
interface ChatReader {
  /** The conversation of `rows`; while `busy`, a call that is not done runs. */
  items(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[]
  /** What it asks; `null` for a tool that asks in its terminal alone. */
  askCard: ((ask: ChatViewAsk) => AskCard) | null
  /**
   * Whether all the tool's commands can be sent from the chat, so that one is
   * found by any part of its name. Where some are its terminal's alone, their
   * names are not to be taken for a part of another's.
   */
  takesAllCommands: boolean
  /** Whether its sessions show as a chat until the user picks their terminal: those of a tool that has none of its own. */
  showsFirst: boolean
}

export const CHAT_READERS: Readonly<Record<ChatViewTool, ChatReader>> = {
  claude: {
    items: claudeItems,
    askCard: claudeAskCard,
    takesAllCommands: true,
    showsFirst: false,
  },
  codex: {
    items: codexItems,
    askCard: codexAskCard,
    takesAllCommands: false,
    showsFirst: false,
  },
  opencode: {
    items: openCodeItems,
    askCard: openCodeAskCard,
    takesAllCommands: false,
    showsFirst: false,
  },
  pi: { items: piItems, askCard: null, takesAllCommands: false, showsFirst: false },
  deepseek: {
    items: deepSeekItems,
    askCard: deepSeekAskCard,
    takesAllCommands: true,
    showsFirst: true,
  },
}

/** Something an agent asks, with what the chat view shows of it. */
export interface Asked<Card extends AskCard = AskCard> {
  ask: ChatViewAsk
  card: Card
}

/** What an agent asks, first of all: whether to go by its plan, and anything else. */
export function firstAsks(
  tool: ChatViewTool,
  asks: readonly ChatViewAsk[],
): {
  plan: Asked<Extract<AskCard, { kind: 'plan' }>> | null
  other: Asked<Exclude<AskCard, { kind: 'plan' }>> | null
} {
  const { askCard } = CHAT_READERS[tool]
  let [plan, other]: [Asked | null, Asked | null] = [null, null]
  for (const ask of asks) {
    const card = askCard?.(ask)
    if (card === undefined) continue
    if (card.kind === 'plan') plan ??= { ask, card }
    else other ??= { ask, card }
  }
  return { plan, other } as ReturnType<typeof firstAsks>
}

/** What an agent is thinking, or was just now, once it tells some of that, as its row will show it. */
export function thoughtItems(thought: ChatViewContent['thought']): ChatViewItem[] {
  if (thought === null || thought.text.trim() === '') return []
  return [{ kind: 'thought', status: thought.ended === undefined ? 'running' : 'done', ...thought }]
}

/** The calls an agent is writing, as their rows will show them. */
export function writtenItems(tool: ChatViewTool, uses: ChatViewContent['calls']): ChatViewItem[] {
  if (uses.length === 0) return []
  const row: ChatViewRow = { id: '', role: 'assistant', text: '', uses: [...uses] }
  return CHAT_READERS[tool]
    .items([row], true)
    .map((item) =>
      item.kind === 'calls'
        ? { ...item, calls: item.calls.map((call) => ({ ...call, writing: true })) }
        : item.kind === 'plan'
          ? { ...item, writing: true }
          : item,
    )
}

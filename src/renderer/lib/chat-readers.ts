import type {
  AskCard,
  AskedQuestion,
  ChatViewAsk,
  ChatViewContent,
  ChatViewItem,
  ChatViewRow,
  ChatViewTool,
} from '../../shared/chat-view'
import { antigravityAskCard, antigravityItems } from '../../shared/antigravity-conversation'
import { claudeAskCard, claudeItems } from '../../shared/claude-conversation'
import { codexAskCard, codexItems } from '../../shared/codex-conversation'
import { deepSeekAskCard, deepSeekItems } from '../../shared/deepseek-conversation'
import { grokAskCard, grokItems } from '../../shared/grok-conversation'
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
  antigravity: {
    items: antigravityItems,
    askCard: antigravityAskCard,
    takesAllCommands: true,
    showsFirst: true,
  },
  pi: { items: piItems, askCard: null, takesAllCommands: false, showsFirst: false },
  deepseek: {
    items: deepSeekItems,
    askCard: deepSeekAskCard,
    takesAllCommands: true,
    showsFirst: true,
  },
  grok: {
    items: grokItems,
    askCard: grokAskCard,
    takesAllCommands: true,
    showsFirst: true,
  },
}

/** Something an agent asks, with what the chat view shows of it. */
export interface Asked<Card = AskCard> {
  ask: ChatViewAsk
  card: Card
}

/** What an agent asks first, which is all that the user is asked at a time, as in its terminal; `null` for nothing. */
export function firstAsk(tool: ChatViewTool, asks: readonly ChatViewAsk[]): Asked | null {
  const { askCard } = CHAT_READERS[tool]
  const [ask] = asks
  return askCard === null || ask === undefined ? null : { ask, card: askCard(ask) }
}

/** What an agent asks, where that is of the kind `kind`. */
export function askedAs<Kind extends AskCard['kind']>(
  asked: Asked | null,
  kind: Kind,
): Asked<Extract<AskCard, { kind: Kind }>> | null {
  return asked?.card.kind === kind ? (asked as Asked<Extract<AskCard, { kind: Kind }>>) : null
}

/** What the ids of the rows begin with that have what an agent asked, where it does not keep that itself. */
const ASKED = 'asked:'

/** The id of such a row. */
export function askedId({ id }: ChatViewAsk): string {
  return ASKED + id
}

/** What questions ask, by which they are told from others. */
function wordsOf(questions: readonly AskedQuestion[]): string {
  return questions.map(({ question }) => question).join('\n')
}

/** The id of the last item of a conversation with these questions, where the agent keeps them itself; `null` where it does not. */
export function keptQuestions(
  items: readonly { id: string; questions?: readonly AskedQuestion[] }[],
  questions: readonly AskedQuestion[],
): string | null {
  const words = wordsOf(questions)
  const kept = items.findLast(
    (item) =>
      item.questions !== undefined &&
      !item.id.startsWith(ASKED) &&
      wordsOf(item.questions) === words,
  )
  return kept?.id ?? null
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

import type {
  AskCard,
  ChatViewAsk,
  ChatViewItem,
  ChatViewRow,
  ChatViewTool,
} from '../../shared/chat-view'
import { claudeAskCard, claudeItems } from '../../shared/claude-conversation'
import { codexAskCard, codexItems } from '../../shared/codex-conversation'
import { openCodeAskCard, openCodeItems } from '../../shared/opencode-conversation'

/** What a chat view shows of what a tool tells. */
interface ChatReader {
  /** The conversation of `rows`; while `busy`, a call that is not done runs. */
  items(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[]
  askCard(ask: ChatViewAsk): AskCard
  /**
   * Whether all the tool's commands can be sent from the chat, so that one is
   * found by any part of its name. Where some are its terminal's alone, their
   * names are not to be taken for a part of another's.
   */
  takesAllCommands: boolean
}

export const CHAT_READERS: Readonly<Record<ChatViewTool, ChatReader>> = {
  claude: { items: claudeItems, askCard: claudeAskCard, takesAllCommands: true },
  codex: { items: codexItems, askCard: codexAskCard, takesAllCommands: false },
  opencode: { items: openCodeItems, askCard: openCodeAskCard, takesAllCommands: false },
}

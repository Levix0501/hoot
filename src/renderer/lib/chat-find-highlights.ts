/** The name of the highlight find paints over every match that is not the one it is at. */
export const CHAT_FIND_HIGHLIGHT = 'chat-find'

/** The name of the highlight find paints over the match it is at. */
export const CHAT_FIND_CURRENT_HIGHLIGHT = 'chat-find-current'

/** What one session's find bar lights: all its matches, and the one it is at, if it has a range. */
interface SessionHighlights {
  ranges: readonly Range[]
  current: Range | null
}

/** What each session with an open find bar lights (see `setChatFindHighlights`). */
const sessions = new Map<string, SessionHighlights>()

/** Whether this browser can paint highlights without touching the DOM (see the CSS Custom Highlight API). */
function supported(): boolean {
  return typeof Highlight === 'function' && typeof CSS !== 'undefined' && 'highlights' in CSS
}

/** Paints what every session lights, so that split panes keep their own matches without overwriting each other. */
function rebuild(): void {
  if (!supported()) return
  const matches: Range[] = []
  const current: Range[] = []
  for (const { ranges, current: active } of sessions.values()) {
    for (const range of ranges) if (range !== active) matches.push(range)
    if (active !== null) current.push(active)
  }
  if (matches.length === 0) CSS.highlights.delete(CHAT_FIND_HIGHLIGHT)
  else CSS.highlights.set(CHAT_FIND_HIGHLIGHT, new Highlight(...matches))
  if (current.length === 0) CSS.highlights.delete(CHAT_FIND_CURRENT_HIGHLIGHT)
  else {
    const highlight = new Highlight(...current)
    highlight.priority = 1
    CSS.highlights.set(CHAT_FIND_CURRENT_HIGHLIGHT, highlight)
  }
}

/** Lights `ranges` for `sessionId`, with `current` as the match it is at; it is left out of the other matches so that their color does not blend twice. */
export function setChatFindHighlights(
  sessionId: string,
  ranges: readonly Range[],
  current: Range | null,
): void {
  sessions.set(sessionId, { ranges: [...ranges], current })
  rebuild()
}

/** Takes away what `sessionId` lights, as its find bar closes or its chat unmounts. */
export function clearChatFindHighlights(sessionId: string): void {
  if (!sessions.delete(sessionId)) return
  rebuild()
}

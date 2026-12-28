import { sessionState, type SessionState, type StampedSession } from './session-state'

/**
 * The states of a session that call for the user, by how soon: it waits for
 * an answer; it stopped on an error, or ended unexpectedly; or it is done,
 * which the user has yet to view.
 */
export const CALLING: Partial<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  done: 2,
}

/** A session as `sessionsCalling` takes it. */
export interface CallingSession extends StampedSession {
  /** When it was made, which stands in for `stateSince` where that is not known. */
  createdAt: number
}

/**
 * The sessions of `sessions` that call for the user (see `CALLING`), but
 * those that the user has open, by their ids (`open`): those that call soonest
 * first, and of those that call as soon, the one that has for longest.
 */
export function sessionsCalling<Session extends CallingSession>(
  sessions: readonly Session[],
  open: ReadonlySet<string>,
): Session[] {
  const since = (session: Session) => session.stateSince ?? session.createdAt
  return sessions
    .flatMap((session) => {
      const soon = CALLING[sessionState(session)]
      return soon === undefined || open.has(session.id) ? [] : [{ session, soon }]
    })
    .toSorted((a, b) => a.soon - b.soon || since(a.session) - since(b.session))
    .map(({ session }) => session)
}

/** A row of a list whose rows slide open as they come, and shut as they leave. */
export interface SlidingRow<Item> {
  item: Item
  /**
   * `coming` for a row that came after the list first showed, and `leaving`
   * for one whose item left it, until it is shut; `null` for one that was
   * there from the start.
   */
  motion: 'coming' | 'leaving' | null
}

/**
 * The rows of a list that had `rows` and now holds `items`: one for each of
 * them, and those of the items that left it, each still under the row it was
 * under.
 */
export function slidingRows<Item extends { id: string }>(
  rows: readonly SlidingRow<Item>[],
  items: readonly Item[],
): SlidingRow<Item>[] {
  const next = items.map((item): SlidingRow<Item> => {
    const before = rows.find((row) => row.item.id === item.id)
    return { item, motion: before?.motion === null ? null : 'coming' }
  })
  rows.forEach(({ item }, index) => {
    if (items.some(({ id }) => id === item.id)) return
    const above = rows[index - 1]?.item.id
    const at = next.findIndex((row) => row.item.id === above) + 1
    next.splice(at, 0, { item, motion: 'leaving' })
  })
  return next
}

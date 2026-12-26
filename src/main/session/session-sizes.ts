/** A terminal's size, in character cells. */
export interface TerminalSize {
  cols: number
  rows: number
}

/**
 * The sizes of the sessions' terminals while windows show them: this
 * computer's window, and those of the computers connected to it, each a
 * viewer. Each viewer says the size its terminal's area has room for while
 * it shows a session; the session takes the smallest, in columns and rows
 * apart, so that each of them shows all of it. A session no viewer shows
 * keeps the size it has.
 */
export class SessionSizes {
  /** What each viewer showing a session has room for, by session. */
  private readonly wanted = new Map<string, Map<string, TerminalSize>>()
  /** The size each session took last. */
  private readonly sizes = new Map<string, TerminalSize>()

  /** The size the session took last; `undefined` until a viewer said what it has room for. */
  sizeOf(id: string): TerminalSize | undefined {
    return this.sizes.get(id)
  }

  /** Whether a viewer shows the session now. */
  isShown(id: string): boolean {
    return this.wanted.has(id)
  }

  /**
   * A viewer shows the session, with room for `size`. Returns the size the
   * session takes now if that changed, otherwise `null`.
   */
  want(id: string, viewer: string, size: TerminalSize): TerminalSize | null {
    let viewers = this.wanted.get(id)
    if (viewers === undefined) {
      viewers = new Map()
      this.wanted.set(id, viewers)
    }
    viewers.set(viewer, { cols: size.cols, rows: size.rows })
    return this.settle(id, viewers)
  }

  /**
   * A viewer no longer shows the session. Returns the size the session takes
   * now if that changed, otherwise `null`.
   */
  leave(id: string, viewer: string): TerminalSize | null {
    const viewers = this.wanted.get(id)
    if (viewers === undefined || !viewers.delete(viewer)) return null
    if (viewers.size > 0) return this.settle(id, viewers)
    this.wanted.delete(id)
    return null
  }

  /**
   * A viewer is gone, as a computer whose connection closed. Returns the
   * sessions whose size changed, with the size each takes now.
   */
  leaveAll(viewer: string): [id: string, size: TerminalSize][] {
    const changed: [string, TerminalSize][] = []
    // Leaving one may delete its entry, which iterating a map allows.
    for (const id of this.wanted.keys()) {
      const size = this.leave(id, viewer)
      if (size !== null) changed.push([id, size])
    }
    return changed
  }

  /** The session closed. */
  forget(id: string): void {
    this.wanted.delete(id)
    this.sizes.delete(id)
  }

  private settle(id: string, viewers: ReadonlyMap<string, TerminalSize>): TerminalSize | null {
    let cols = Infinity
    let rows = Infinity
    for (const size of viewers.values()) {
      cols = Math.min(cols, size.cols)
      rows = Math.min(rows, size.rows)
    }
    const last = this.sizes.get(id)
    if (last?.cols === cols && last.rows === rows) return null
    const size = { cols, rows }
    this.sizes.set(id, size)
    return { ...size }
  }
}

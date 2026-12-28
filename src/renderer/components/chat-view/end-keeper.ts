/** How far from its end a conversation still shows it, in CSS pixels. */
const NEAR_END = 24

/** Where the conversations of the sessions were left that did not show their end, for when they show again. */
const places = new Map<string, number>()

/**
 * Keeps the end of a conversation in sight as it grows, until the user
 * scrolls up or opens something in it, and again once they are back at its
 * end. A conversation shows again where it was left.
 */
export class EndKeeper {
  private follows: boolean
  private last: number
  private closed = false
  private readonly observer: ResizeObserver

  /** `view` scrolls `content`, and `onAway` is told whether its end is out of sight. */
  constructor(
    private readonly sessionId: string,
    private readonly view: HTMLElement,
    content: HTMLElement,
    private readonly onAway: (away: boolean) => void,
  ) {
    const place = places.get(sessionId)
    view.scrollTop = place ?? view.scrollHeight
    this.last = view.scrollTop
    this.follows = place === undefined
    this.tell()
    this.observer = new ResizeObserver(() => {
      if (this.follows) view.scrollTop = view.scrollHeight
      else this.stay()
    })
    this.observer.observe(view)
    this.observer.observe(content)
  }

  /** Shows the end, and keeps it in sight. */
  toEnd(): void {
    this.view.scrollTop = this.view.scrollHeight
    this.follow(true)
  }

  /** Takes in that the conversation was scrolled, by the user or as it grew. */
  scrolled(): void {
    const { scrollTop } = this.view
    const up = scrollTop < this.last
    this.last = scrollTop
    if (up && this.left() >= 1) this.follow(false)
    else if (!up && this.left() <= NEAR_END) this.follow(true)
    else this.tell()
  }

  /** Takes in that the user starts to scroll up. */
  leave(): void {
    this.follow(false)
  }

  /** Takes in a click on something that may open: it grows below where it is, which stays in place. */
  clicked(): void {
    this.follow(false)
    requestAnimationFrame(() => {
      if (!this.closed) this.stay()
    })
  }

  /** Ends it, as the conversation no longer shows, and remembers where it was left. */
  close(): void {
    this.closed = true
    this.observer.disconnect()
    if (this.follows) places.delete(this.sessionId)
    else places.set(this.sessionId, this.last)
  }

  /** How much of the conversation is below what shows. */
  private left(): number {
    const { scrollHeight, scrollTop, clientHeight } = this.view
    return scrollHeight - scrollTop - clientHeight
  }

  /** Stays where it is, whatever comes, unless there is nothing below that. */
  private stay(): void {
    this.follow(this.left() < 1)
  }

  private follow(follows: boolean): void {
    this.follows = follows
    this.tell()
  }

  private tell(): void {
    this.onAway(!this.follows && this.left() > NEAR_END)
  }
}

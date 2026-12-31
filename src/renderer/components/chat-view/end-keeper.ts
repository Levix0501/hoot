import { reducedMotion } from '../tasks/fly'

/** How far from its end a conversation still shows it, in CSS pixels. */
const NEAR_END = 24

/** The pace at which a conversation goes to what it is to show, in milliseconds: half the way takes less than two of these, and all but the last bit of it seven. */
const PACE = 60

/** How long what opens in a conversation may take to grow, in milliseconds: a little longer than it does. */
const OPENING_MS = 380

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
  /** Runs while something opens. */
  private opening: ReturnType<typeof setTimeout> | null = null
  /** How often it was to show something. */
  private shown = 0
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
      else if (this.opening === null) this.stay()
    })
    this.observer.observe(view)
    this.observer.observe(content)
  }

  /** Shows the end, and keeps it in sight. */
  toEnd(): void {
    this.view.scrollTop = this.view.scrollHeight
    this.follow(true)
  }

  /**
   * Shows what is `top` below the start, and stays there whatever comes,
   * unless that is the end. It gets there at once, or `smooth`ly, as a spring
   * does, until something else scrolls it. On a long way, it leaves out all
   * but the start and the end, at full speed, so that it takes no longer.
   */
  show(top: number, smooth: boolean): void {
    const { view } = this
    const from = view.scrollTop
    const to = Math.min(top, view.scrollHeight - view.clientHeight)
    const showing = ++this.shown
    if (Math.abs(to - from) < 1) return
    this.follow(false)
    if (!smooth || reducedMotion()) {
      view.scrollTop = to
      return
    }
    const way = Math.sign(to - from) * Math.min(Math.abs(to - from), 2 * view.clientHeight)
    const start = performance.now()
    let at = from
    const step = (now: number) => {
      if (this.closed || this.shown !== showing || Math.abs(view.scrollTop - at) > 1) return
      const time = Math.max(0, now - start) / PACE
      const left = way * (1 + time) * Math.exp(-time)
      if (Math.abs(left) < 0.5) at = to
      else at = Math.abs(left) > Math.abs(way) / 2 ? from + way - left : to - left
      view.scrollTop = at
      if (at !== to) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  /** Where it is, for `backTo`; `null` while it keeps its end in sight. */
  get place(): number | null {
    return this.follows ? null : this.view.scrollTop
  }

  /** Goes back at once to where it was. */
  backTo(place: number | null): void {
    if (place === null) this.toEnd()
    else {
      this.follow(false)
      this.show(place, false)
    }
  }

  /** Takes in that the conversation was scrolled, by the user or as it grew. */
  scrolled(): void {
    const { scrollTop } = this.view
    if (scrollTop === this.last) return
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

  /** Takes in a click on a button in it, which stays in place: what it opens grows below it, and what it shuts goes from there. */
  clicked(button: Element): void {
    this.follow(false)
    if (button.getAttribute('aria-expanded') === 'false') {
      this.doneOpening()
      // The browser would keep what is below in place instead.
      this.view.style.overflowAnchor = 'none'
      this.opening = setTimeout(() => {
        this.doneOpening()
        this.stay()
      }, OPENING_MS)
      return
    }
    // What is shut may begin out of sight, above the top, where its line stayed.
    if (button.matches('[data-chat-fold]')) {
      const { view } = this
      const shut = button.closest('[data-chat-folds]')!
      const above = view.getBoundingClientRect().top - shut.getBoundingClientRect().top
      if (above > 0) view.scrollTop -= above
    }
    requestAnimationFrame(() => {
      if (!this.closed) this.stay()
    })
  }

  /** Ends it, as the conversation no longer shows, and remembers where it was left. */
  close(): void {
    this.closed = true
    this.doneOpening()
    this.observer.disconnect()
    if (this.follows) places.delete(this.sessionId)
    else places.set(this.sessionId, this.last)
  }

  /** Ends what holds while something opens, if anything does. */
  private doneOpening(): void {
    if (this.opening === null) return
    clearTimeout(this.opening)
    this.opening = null
    const { view } = this
    view.style.overflowAnchor = ''
    // The browser would yet put back what it kept in place before that; a scroll has it pick anew.
    const at = view.scrollTop
    view.scrollTop = at + (at > 0 ? -1 : 1)
    view.scrollTop = at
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

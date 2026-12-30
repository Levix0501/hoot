import { reducedMotion } from '../tasks/fly'

/** How many characters of a text come at once at least for them to show one after another: an agent writes fewer at a time. */
const PIECE = 60

/** How long that takes, in milliseconds: for each line, and at most. */
const LINE_MS = 150
const MOST_MS = 450

/** What has a text show down to an edge, which goes from `from` below its top to `to`. */
interface Unrolling {
  animation: Animation
  from: number
  to: number
}

/** A text as it was drawn last. */
interface Drawn {
  length: number
  /** `null` where that was not looked at. */
  height: number | null
  unrolling: Unrolling | null
}

/** The texts, by the elements around them. */
const texts = new WeakMap<Element, Drawn>()

/** Where the edge is now, and how long it has to go, in milliseconds; `null` once all of the text shows. */
function edgeOf({ animation, from, to }: Unrolling): { at: number; ms: number } | null {
  const { progress, endTime, localTime } = animation.effect!.getComputedTiming()
  if (typeof progress !== 'number') return null
  return { at: from + (to - from) * progress, ms: Number(endTime) - Number(localTime) }
}

/**
 * Has what comes of a text in one piece show in the order it is read, with
 * the element around it growing as it does. All of the text is there, with
 * `length` characters now. If it `isNew`, it is a piece as a whole.
 */
export function unroll(around: HTMLElement, length: number, isNew: boolean): void {
  const before = texts.get(around) ?? (isNew ? { length: 0, height: 0, unrolling: null } : null)
  if (before === null) {
    texts.set(around, { length, height: null, unrolling: null })
    return
  }
  const text = around.firstElementChild as HTMLElement
  const { offsetHeight: height, offsetWidth: width } = text
  const edge = before.unrolling && edgeOf(before.unrolling)
  const after: Drawn = { length, height, unrolling: edge && before.unrolling }
  texts.set(around, after)

  const isPiece = length - before.length >= PIECE && !reducedMotion()
  const isLonger = edge !== null && height !== before.height
  if (before.height === null || !(isPiece || isLonger)) return
  const line = Number.parseFloat(getComputedStyle(text).lineHeight)
  const shown = edge === null ? Math.max(before.height, line) : around.offsetHeight
  before.unrolling?.animation.cancel()
  after.unrolling = null
  const lines = (height - shown) / line
  if (lines < 0.5) return

  // On its way across a line, the edge falls by that; it is as soft as a line is high.
  const angle = 180 - (Math.atan2(line, width) * 180) / Math.PI
  const from = edge?.at ?? (before.height === 0 ? 0 : before.height + line)
  const to = height + line
  const still = {
    overflow: 'clip',
    maskImage: `linear-gradient(${angle}deg, #000 calc(50% - ${line / 2}px), #0000 calc(50% + ${line / 2}px))`,
    maskRepeat: 'no-repeat',
    maskSize: `100% ${2 * to}px`,
  }
  const animation = around.animate(
    [
      { ...still, height: `${shown}px`, maskPosition: `0 ${from - to}px` },
      { height: `${height}px`, offset: Math.max(0, (height - line - from) / (to - from)) },
      { ...still, height: `${height}px`, maskPosition: '0 0' },
    ],
    {
      duration: isPiece ? Math.min(MOST_MS, (lines + 1) * LINE_MS) : edge!.ms,
      easing: 'ease-out',
    },
  )
  after.unrolling = { animation, from, to }
}

/** Has `animation` go on in `element`. */
export function goOnIn(element: Element, animation: Animation | undefined): void {
  const effect = animation?.effect
  if (effect instanceof KeyframeEffect) effect.target = element
}

/** Has the text that was in `before`, if one was, go on in `around`. */
export function unrollIn(around: Element, before: Element): void {
  const text = texts.get(before)
  if (text === undefined) return
  texts.set(around, text)
  goOnIn(around, text.unrolling?.animation)
}

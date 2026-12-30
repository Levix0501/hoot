import { SPRING } from './spring'

/** Whether the system asks for less motion. */
const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Slides a card in from the right edge of what it is in, or out past it, from where it is if it slides already. */
export function slide(card: HTMLElement | null, into: boolean, onOut: () => void): void {
  if (card === null) return
  const sliding = card.getAnimations()
  const width = card.getBoundingClientRect().width
  const from =
    sliding.length > 0 || card.style.marginRight !== ''
      ? Number.parseFloat(getComputedStyle(card).marginRight)
      : into
        ? -width
        : 0
  const to = into ? 0 : -width
  stopSliding(card)
  const animation = card.animate(
    [{ marginRight: `${from}px` }, { marginRight: `${to}px` }],
    reducedMotion() ? { duration: 0 } : SPRING,
  )
  animation.onfinish = () => {
    if (into) return
    // Out of sight until it leaves the page, not back in place for a frame.
    card.style.marginRight = `${to}px`
    onOut()
  }
}

export function stopSliding(card: HTMLElement | null): void {
  if (card === null) return
  for (const animation of card.getAnimations()) animation.cancel()
  card.style.removeProperty('margin-right')
}

/** Has a card go from the width it had, `from`, to the one it has now. */
export function changeWidth(card: HTMLElement | null, from: number): void {
  if (card === null || reducedMotion()) return
  for (const animation of card.getAnimations()) animation.cancel()
  const to = card.getBoundingClientRect().width
  if (Math.abs(to - from) < 0.5) return
  card.animate([{ width: `${from}px` }, { width: `${to}px` }], SPRING)
}

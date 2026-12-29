/** How long a scrollbar stays in sight once nothing scrolls any more, in milliseconds. */
const LINGER_MS = 850

/** How long after the user's input something still scrolls by it, as smooth scrolling does, in milliseconds. */
const INPUT_MS = 300

const LISTENER = { capture: true, passive: true } as const

/**
 * Whether a point of the window is on a scrollbar of `element`: between what
 * shows of its content and its edge, at a side it scrolls along. What happens
 * on a scrollbar happens on the element that scrolls.
 */
export function isOnScrollbar(
  element: Pick<
    Element,
    | 'getBoundingClientRect'
    | 'clientLeft'
    | 'clientTop'
    | 'clientWidth'
    | 'clientHeight'
    | 'scrollWidth'
    | 'scrollHeight'
  >,
  x: number,
  y: number,
): boolean {
  const { left, top } = element.getBoundingClientRect()
  return (
    (element.scrollHeight > element.clientHeight &&
      x >= left + element.clientLeft + element.clientWidth) ||
    (element.scrollWidth > element.clientWidth &&
      y >= top + element.clientTop + element.clientHeight)
  )
}

/**
 * What says whether the scrollbar of `scroller` is in sight: itself or, for
 * what scrolls in the text of an editor, the editor, which draws anew what is
 * changed in its text.
 */
function tellerOf(scroller: Element): Element {
  return scroller.closest('.ProseMirror') ?? scroller
}

/** What says it for the scrollbar under the pointer, if one is there. */
function tellerAt(event: PointerEvent): Element | null {
  const [target] = event.composedPath()
  if (!(target instanceof Element)) return null
  const terminalBar = target.closest('.xterm-scrollbar')
  if (terminalBar !== null) return terminalBar.parentElement
  return isOnScrollbar(target, event.clientX, event.clientY) ? tellerOf(target) : null
}

/**
 * Says in `data-scrollbar` which scrollbars are in sight (scrollbars.css):
 * `pointed` for the one under the pointer, and `scrolled` for that of what the
 * user scrolls, or scrolled or pointed at a moment ago. What scrolls without
 * them, as a chat does while its answer comes in, shows none. The attribute
 * stays when neither is so any more, for the scrollbar to fade out.
 */
export function watchScrollbars(): void {
  const inSight: Record<'pointed' | 'scrolled', Element | null> = { pointed: null, scrolled: null }
  const show = (as: keyof typeof inSight, next: Element | null) => {
    const last = inSight[as]
    if (next === last) return
    inSight[as] = next
    for (const teller of [last, next]) {
      teller?.setAttribute(
        'data-scrollbar',
        teller === inSight.pointed ? 'pointed' : teller === inSight.scrolled ? 'scrolled' : '',
      )
    }
  }

  let lingering: ReturnType<typeof setTimeout> | undefined
  const scrolled = (teller: Element) => {
    show('scrolled', teller)
    clearTimeout(lingering)
    lingering = setTimeout(() => show('scrolled', null), LINGER_MS)
  }
  const point = (teller: Element | null) => {
    if (inSight.pointed !== null && teller !== inSight.pointed) scrolled(inSight.pointed)
    show('pointed', teller)
  }

  /** What the user's last input was in, from the inside out, and when it came. */
  let path: EventTarget[] = []
  let at = -Infinity
  const onScroll = ({ target }: Event) => {
    if (target instanceof Element && path.includes(target) && performance.now() - at < INPUT_MS) {
      scrolled(tellerOf(target))
    }
  }
  const onInput = (event: Event) => {
    path = event.composedPath()
    at = performance.now()
    for (const target of path) {
      // What scrolls in a shadow root tells nobody outside it.
      if (target instanceof ShadowRoot) target.addEventListener('scroll', onScroll, LISTENER)
      // Nor does a terminal, whose rows xterm.js scrolls by itself.
      else if (
        event.type === 'wheel' &&
        target instanceof Element &&
        target.classList.contains('xterm-scrollable-element')
      ) {
        scrolled(target)
      }
    }
  }

  for (const type of ['wheel', 'keydown', 'touchmove']) {
    window.addEventListener(type, onInput, LISTENER)
  }
  window.addEventListener('scroll', onScroll, LISTENER)
  // With a button down, the pointer drags something, as a scrollbar, wherever it goes.
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) point(tellerAt(event))
    },
    LISTENER,
  )
  document.documentElement.addEventListener('pointerleave', () => point(null))
}

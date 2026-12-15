import { useLayoutEffect, useRef, type ComponentProps, type CSSProperties } from 'react'
import { cn } from '../lib/utils'

/** How fast a text that is cut off scrolls, in pixels a second. */
const SPEED = 40

/**
 * A text on one line which, while it is cut off, fades out toward its end;
 * and while the pointer is on what holds it, the closest element marked
 * `data-scroll-scope`, scrolls from right to left after a moment, at a
 * steady pace, until its end shows, where it stops, the fade moving to its
 * start. As the pointer leaves, it comes back. Without such an element, it
 * stays still. A text that shows whole neither fades nor scrolls. `fade` is
 * how wide the fade is.
 */
export function ScrollingText({
  children,
  className,
  style,
  fade = '1.75rem',
  ...props
}: ComponentProps<'span'> & { fade?: string }) {
  const boxRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const box = boxRef.current
    const text = textRef.current
    if (box === null || text === null) return
    // How far the text reaches past its box: their widths as laid out, which
    // do not change as the text scrolls.
    const measure = () => {
      const over = Math.max(0, text.offsetWidth - box.clientWidth)
      box.toggleAttribute('data-cut', over > 0)
      box.style.setProperty('--scroll-by', `${-over}px`)
      box.style.setProperty('--scroll-for', `${over / SPEED}s`)
    }
    const resizes = new ResizeObserver(measure)
    resizes.observe(box)
    resizes.observe(text)
    const scope = box.closest<HTMLElement>('[data-scroll-scope]')
    if (scope === null) return () => resizes.disconnect()
    const enter = () => {
      measure()
      box.toggleAttribute('data-scrolling', true)
    }
    const leave = () => box.toggleAttribute('data-scrolling', false)
    scope.addEventListener('pointerenter', enter)
    scope.addEventListener('pointerleave', leave)
    if (scope.matches(':hover')) enter()
    return () => {
      resizes.disconnect()
      scope.removeEventListener('pointerenter', enter)
      scope.removeEventListener('pointerleave', leave)
    }
  }, [])

  return (
    <span
      ref={boxRef}
      // The fade is drawn by a mask as wide as the box and the fade together,
      // with a fade at each end: lined up with the box's end, the one at its
      // start lies outside the box, and as it slides in step with the text,
      // the fade moves from the end to the start.
      className={cn(
        'group/scroll min-w-0 overflow-hidden whitespace-nowrap transition-[mask-position] duration-200 ease-out [mask-position:100%_0] data-cut:[mask-image:linear-gradient(to_right,transparent,black_var(--fade),black_calc(100%-var(--fade)),transparent)] data-cut:[mask-size:calc(100%+var(--fade))_100%] data-cut:[mask-repeat:no-repeat] data-scrolling:[mask-position:0_0] data-scrolling:delay-500 data-scrolling:duration-(--scroll-for) data-scrolling:ease-linear motion-reduce:transition-none',
        className,
      )}
      style={{ '--fade': fade, ...style } as CSSProperties}
      {...props}
    >
      <span
        ref={textRef}
        className="inline-block transition-[translate] duration-200 ease-out group-data-scrolling/scroll:translate-x-(--scroll-by) group-data-scrolling/scroll:delay-500 group-data-scrolling/scroll:duration-(--scroll-for) group-data-scrolling/scroll:ease-linear motion-reduce:transition-none"
      >
        {children}
      </span>
    </span>
  )
}

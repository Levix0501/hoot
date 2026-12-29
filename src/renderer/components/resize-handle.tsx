import {
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { SPRING } from '../lib/spring'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import type { SplitAxis } from '../store/pane-layout'

/** What a handle moves, from when it is taken hold of until it is let go of. */
export interface Hold {
  /**
   * Has the handle `delta` CSS pixels right of where it was, or below it: as
   * far that way as it goes, for one that is infinite.
   */
  move(delta: number): void
  /** Keeps the sizes it gave. */
  end(): void
}

/** How far an arrow key moves a handle, in CSS pixels, and with Shift. */
const STEP = 16
const LONG_STEP = 64

/** The handle's bar grows as a spring does, and changes its color sooner. */
const BAR_TRANSITION = [
  ...['width', 'height'].map((size) => `${size} ${SPRING.duration}ms ${SPRING.easing}`),
  'background-color 150ms',
].join(', ')

/** The keys that move a handle, by the way they do. */
const KEYS: Record<SplitAxis, Partial<Record<string, -1 | 1>>> = {
  row: { ArrowLeft: -1, ArrowRight: 1 },
  column: { ArrowUp: -1, ArrowDown: 1 },
}

/**
 * The handle in the gap between two cards of the main area, which resizes
 * them: a short bar in the middle of the gap, which gets longer and blue while
 * it is held. It takes the pointer 4px past either side of the gap. Dragging
 * it moves it, as do the arrow keys while it has the keyboard focus, and Home
 * and End as far as it goes; a double click or Enter puts it back where it was
 * at first (`reset`). Pressing it leaves the keyboard focus where it is.
 */
export function ResizeHandle({
  axis,
  label,
  value,
  hold,
  reset,
  className,
  style,
  testId,
}: {
  /** How the two cards lie: side by side, or one above the other. */
  axis: SplitAxis
  label: string
  /** The share of the room before it, in percent. */
  value: number
  /** Takes hold of it; `null` while there is nothing to move. */
  hold: () => Hold | null
  reset: () => void
  className?: string
  style?: CSSProperties
  testId: string
}) {
  const setPaneResizing = useAppStore((state) => state.setPaneResizing)
  const [held, setHeld] = useState(false)
  const across = axis === 'row'

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    if (down.button !== 0) return
    const moving = hold()
    if (moving === null) return
    const { pointerId } = down
    const start = across ? down.clientX : down.clientY
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      moving.move((across ? event.clientX : event.clientY) - start)
    }
    // On the window, as what is resized may hide, and the handle with it.
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      moving.end()
      setHeld(false)
      setPaneResizing(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    setHeld(true)
    setPaneResizing(true)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const way = KEYS[axis][event.key]
    const delta =
      event.key === 'Home'
        ? -Infinity
        : event.key === 'End'
          ? Infinity
          : way === undefined
            ? null
            : way * (event.shiftKey ? LONG_STEP : STEP)
    if (delta === null && event.key !== 'Enter') return
    event.preventDefault()
    if (delta === null) reset()
    else {
      const moving = hold()
      moving?.move(delta)
      moving?.end()
    }
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={across ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      className={cn(
        'group/handle relative z-10 flex shrink-0 touch-none items-center justify-center outline-none select-none [app-region:no-drag] before:absolute data-held:z-50',
        across
          ? 'w-2 cursor-col-resize before:-inset-x-1 before:inset-y-0'
          : 'h-2 cursor-row-resize before:inset-x-0 before:-inset-y-1',
        className,
      )}
      style={style}
      onPointerDown={onPointerDown}
      onMouseDown={(event) => event.preventDefault()}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      data-testid={testId}
      data-axis={axis}
      data-held={held || undefined}
    >
      <span
        className={cn(
          'rounded-full bg-muted-foreground/24 group-hover/handle:bg-muted-foreground/48 group-focus-visible/handle:bg-ring motion-reduce:transition-none!',
          across ? 'h-8 w-1 group-data-held/handle:h-14' : 'h-1 w-8 group-data-held/handle:w-14',
          'group-data-held/handle:bg-blue-500',
        )}
        style={{ transition: BAR_TRANSITION }}
      />
      {/* Over the whole window, so that the cursor is this one wherever the pointer goes. */}
      {held && <span className="fixed inset-0" />}
    </div>
  )
}

/**
 * How wide the card is that a handle resizes, at the card's foot, while the
 * handle is held. Whoever moves the handle writes it.
 */
export function WidthBubble({ shown, ref }: { shown: boolean; ref: React.Ref<HTMLSpanElement> }) {
  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        'pointer-events-none absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-foreground px-2 py-0.5 font-mono text-[0.6875rem] text-background tabular-nums transition-[opacity,translate] duration-200',
        !shown && 'translate-y-1 opacity-0',
      )}
      data-testid="width-bubble"
    />
  )
}

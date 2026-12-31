import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefCallback,
} from 'react'
import { reducedMotion } from '../tasks/fly'
import { goOnIn, unroll, unrollIn } from './unroll'

/** How something moves to its place. */
interface Move {
  frames: PropertyIndexedKeyframes
  timing: KeyframeAnimationOptions
}

/** How whatever comes into a chat does. */
const COMES: Move = {
  frames: { opacity: [0, 1], transform: ['translateY(4px)', 'none'] },
  timing: { duration: 200, easing: 'cubic-bezier(0, 0, 0.2, 1)' },
}

/** How what stands behind something comes up from there. */
export const COMES_UP: Move = {
  frames: { transform: ['translateY(100%)', 'none'] },
  timing: { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
}

/** Whether what is around something was drawn before that came. */
const Around = createContext({ wasThere: false })

/**
 * What is around things that come into a chat by themselves. Those it comes
 * with are in their places; those that come once it is there move to theirs
 * (see `useArrival`), but not while it is not `ready`.
 */
export function Arrivals({ ready = true, children }: { ready?: boolean; children: ReactNode }) {
  const [around] = useState(() => ({ wasThere: false }))
  useLayoutEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => {
      around.wasThere = true
    })
    return () => {
      cancelAnimationFrame(frame)
      around.wasThere = false
    }
  }, [around, ready])
  return <Around value={around}>{children}</Around>
}

/** What left by each name with the change that is being drawn. */
const left = new Map<string, HTMLElement[]>()

function leave(name: string, element: HTMLElement): void {
  if (left.size === 0) queueMicrotask(() => left.clear())
  const all = left.get(name)
  if (all === undefined) left.set(name, [element])
  else all.push(element)
}

/** What has things that came move to their places. */
const moves = new WeakMap<Element, Animation>()

/**
 * The ref of something that comes into a chat by itself, all of which moves to
 * its place in the same way, unless it is given another. Where something
 * leaves by the same `name` at the same time, it is that one in another place,
 * where it goes on as it was, as a message does that was on its way into the
 * conversation. What goes by another name from then on, as it says something
 * else, comes anew.
 */
export function useArrival(name: string, comes: Move = COMES): RefCallback<HTMLElement> {
  const around = use(Around)
  return useCallback(
    (element) => {
      if (element === null) return undefined
      const before = left.get(name)?.shift()
      if (before === undefined) {
        const isNew = around.wasThere && !reducedMotion()
        if (isNew) moves.set(element, element.animate(comes.frames, comes.timing))
      } else {
        const move = moves.get(before)
        if (move !== undefined) moves.set(element, move)
        goOnIn(element, move)
        unrollIn(element, before)
      }
      return () => leave(name, element)
    },
    [around, name, comes],
  )
}

/**
 * The ref of the element around `text`, which an agent wrote, or still writes.
 * That comes by `name` as all else does (see `useArrival`), and what of it
 * comes in one piece shows in the order it is read (see `unroll`).
 */
export function useUnrolling(name: string, text: string): RefCallback<HTMLElement> {
  const around = use(Around)
  const arrival = useArrival(name)
  const latest = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (latest.current !== null) unroll(latest.current, text.length, around.wasThere)
  }, [around, text])
  return useCallback(
    (element) => {
      latest.current = element
      return arrival(element)
    },
    [arrival],
  )
}

/** A piece of a line that comes into it by itself (see `useArrival`). */
export function Arriving({ name, ...props }: ComponentProps<'span'> & { name: string }) {
  return <span ref={useArrival(name)} {...props} />
}

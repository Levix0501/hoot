import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefCallback,
} from 'react'
import { reducedMotion } from '../tasks/fly'

/** How whatever comes into a chat moves to its place. */
const MOVE = { opacity: [0, 1], transform: ['translateY(4px)', 'none'] }
const TIMING = { duration: 200, easing: 'cubic-bezier(0, 0, 0.2, 1)' }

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

/** How many left by each name with the change that is being drawn. */
const left = new Map<string, number>()

function leave(name: string): void {
  if (left.size === 0) queueMicrotask(() => left.clear())
  left.set(name, (left.get(name) ?? 0) + 1)
}

/** Whether what comes by `name` is one that left by it, in another place. */
function moved(name: string): boolean {
  const count = left.get(name) ?? 0
  if (count > 0) left.set(name, count - 1)
  return count > 0
}

/**
 * The ref of something that comes into a chat by itself, all of which moves to
 * its place in the same way. Where something leaves by the same `name` at the
 * same time, it is that one in another place, which it has at once, as a
 * message has that was on its way into the conversation. What goes by another
 * name from then on, as it says something else, comes anew.
 */
export function useArrival(name: string): RefCallback<HTMLElement> {
  const around = use(Around)
  return useCallback(
    (element) => {
      const isNew = !moved(name) && around.wasThere
      if (isNew && !reducedMotion()) element?.animate(MOVE, TIMING)
      return () => leave(name)
    },
    [around, name],
  )
}

/** A piece of a line that comes into it by itself (see `useArrival`). */
export function Arriving({ name, ...props }: ComponentProps<'span'> & { name: string }) {
  return <span ref={useArrival(name)} {...props} />
}

import { useEffect, useState } from 'react'

/** How often a count that goes up is told anew, in milliseconds. */
const TOLD_MS = 100

/**
 * A count that is known anew only now and then, as it goes up in between: it
 * is what is known after `ms` milliseconds, and never more. Less it is at once.
 */
export function useCountedUp(count: number, ms: number): number {
  const [shown, setShown] = useState(count)
  if (shown > count) setShown(count)
  useEffect(() => {
    let left = Math.round(ms / TOLD_MS)
    const timer = setInterval(() => {
      const times = left
      setShown((now) => now + Math.ceil((count - now) / times))
      left -= 1
      if (left === 0) clearInterval(timer)
    }, TOLD_MS)
    return () => clearInterval(timer)
  }, [count, ms])
  return shown
}

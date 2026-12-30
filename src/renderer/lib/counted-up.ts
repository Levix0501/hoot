import { useEffect, useRef, useState } from 'react'

/** How often a count that goes up is told anew, in milliseconds: too often for each number to be read, so that it seems to flow, but not with each frame, which takes four times the work. */
const TOLD_MS = 50
/** What part of the way to what it follows it goes each time: so little that more is known before it is there, and it never has to wait. */
const PART = 0.08

/**
 * A count that is known anew only now and then, and in leaps, as it goes up in
 * between: at a pace that does not leap, and never past what is known. Less it
 * is at once. What uses it is drawn anew each time, so that is best small.
 */
export function useCountedUp(count: number): number {
  const [shown, setShown] = useState(count)
  if (shown > count) setShown(count)
  /** Where it is, and what it follows, which follows what is known in the same way: hence the even pace. */
  const at = useRef({ known: count, ahead: count, shown: count })
  useEffect(() => {
    const now = at.current
    now.known = count
    now.ahead = Math.min(now.ahead, count)
    now.shown = Math.min(now.shown, count)
  }, [count])
  const goesOn = shown < count
  useEffect(() => {
    if (!goesOn) return
    const now = at.current
    const timer = setInterval(() => {
      now.ahead += (now.known - now.ahead) * PART
      now.shown += (now.ahead - now.shown) * PART
      setShown(Math.round(now.shown))
    }, TOLD_MS)
    return () => clearInterval(timer)
  }, [goesOn])
  return shown
}

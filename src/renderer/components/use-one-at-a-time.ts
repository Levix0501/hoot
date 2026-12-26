import { useRef } from 'react'

/** Gives a function that does what it is given, unless what it was given before is not done yet. */
export function useOneAtATime(): (what: () => Promise<void>) => Promise<void> {
  const busy = useRef(false)
  return async (what) => {
    if (busy.current) return
    busy.current = true
    try {
      await what()
    } finally {
      busy.current = false
    }
  }
}

import { useEffect, useState } from 'react'

/** Whether `what` holds for `ms` milliseconds, or, where it is a text, has been the same one. */
export function useLasting(what: boolean | string | null, ms: number): boolean {
  const [lasting, setLasting] = useState<typeof what>(false)
  const holds = what !== false && what !== null
  useEffect(() => {
    if (!holds) return
    const timer = setTimeout(() => setLasting(what), ms)
    return () => {
      clearTimeout(timer)
      setLasting(false)
    }
  }, [holds, what, ms])
  return holds && lasting === what
}

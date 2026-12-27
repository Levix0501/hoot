import { useEffect, useState } from 'react'

/** Whether something was copied a moment ago, and a way to say that it just was. */
export function useCopied(): [copied: boolean, markCopied: () => void] {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1200)
    return () => window.clearTimeout(timer)
  }, [copied])
  return [copied, () => setCopied(true)]
}

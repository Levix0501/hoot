import { useEffect, useRef, useState } from 'react'

/**
 * A text of Hoot's as the user edits it in the settings: what they typed is
 * saved as they leave its field, and as the page or the panel closes.
 */
export function useDraft<T>(saved: T, save: (text: T) => void) {
  /** What the user typed since it was last saved; `null` for nothing. */
  const [draft, setDraft] = useState<T | null>(null)
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    save(draft)
  }
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => () => latest.current(), [])
  return { text: draft ?? saved, setDraft, commit }
}

import { useEffect, useState } from 'react'
import type { InfoBarReport } from '../../shared/info-bar'
import type { SystemMemory } from '../../shared/usage'
import { api } from '../lib/api'

/** How often a session's report is read again. */
const REPORT_INTERVAL_MS = 500
/** How often the computer's memory is looked at again. */
const MEMORY_INTERVAL_MS = 2_000

/**
 * Gives `got` what `read` gives, again and again while the window shows: at
 * once, as it shows again, and `interval` milliseconds after each read.
 * Returns what stops it.
 */
function poll<T>(read: () => Promise<T>, interval: number, got: (value: T) => void): () => void {
  let stopped = false
  let busy = false
  let timer: number | undefined
  const look = async () => {
    window.clearTimeout(timer)
    if (stopped || busy || document.visibilityState === 'hidden') return
    busy = true
    try {
      const value = await read()
      if (!stopped) got(value)
    } catch {
      // The next look tries again.
    } finally {
      busy = false
    }
    if (!stopped) timer = window.setTimeout(() => void look(), interval)
  }
  const shown = () => {
    if (document.visibilityState === 'visible') void look()
  }
  void look()
  document.addEventListener('visibilitychange', shown)
  return () => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', shown)
  }
}

/**
 * What Hoot's plugin in a Claude Code session last reported (see
 * `InfoBarReport`); `null` before it reported anything, and without a session.
 * A read that finds none once one was found, as of the file while the plugin
 * writes it, keeps the report found last.
 */
export function useInfoBarReport(sessionId: string | null): InfoBarReport | null {
  const [report, setReport] = useState<InfoBarReport | null>(null)
  useEffect(() => {
    if (sessionId === null) return
    return poll(
      () => api.getInfoBarReport(sessionId),
      REPORT_INTERVAL_MS,
      (found) => {
        if (found !== null) setReport(found)
      },
    )
  }, [sessionId])
  return report
}

/** The computer's memory; `null` before Hoot looked. */
export function useSystemMemory(): SystemMemory | null {
  const [memory, setMemory] = useState<SystemMemory | null>(null)
  useEffect(() => poll(() => api.getSystemMemory(), MEMORY_INTERVAL_MS, setMemory), [])
  return memory
}

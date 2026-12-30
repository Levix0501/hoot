import { useEffect, useState } from 'react'
import type { ToolCall } from '../../shared/chat-view'
import type { Language } from '../../shared/i18n/languages'
import { currentLanguage } from '../../shared/i18n/messages'

const SECOND_MS = 1_000
const MINUTE_MS = 60 * SECOND_MS

/** Something for each language, made as it is first used in it: to make a format takes far longer than to use it. */
function inEach<T>(make: (language: Language) => T): () => T {
  const made = new Map<Language, T>()
  return () => {
    const language = currentLanguage()
    const own = made.get(language) ?? make(language)
    made.set(language, own)
    return own
  }
}

const durations = inEach((language) => {
  // The narrow units leave no space after a number in Chinese, and are English in Japanese.
  const style = /^(?:zh|ja)/.test(language) ? 'short' : 'narrow'
  return {
    seconds: new Intl.DurationFormat(language, { style, secondsDisplay: 'always' }),
    longer: new Intl.DurationFormat(language, { style }),
  }
})

/** How long `ms` milliseconds are, in seconds that are over, such as `4s`, `1m 24s` or `2h 5m`. */
export function durationText(ms: number): string {
  const all = Math.max(0, Math.floor(ms / SECOND_MS))
  const hours = Math.floor(all / 3_600)
  const minutes = Math.floor(all / 60) % 60
  // Beside hours, seconds say nothing.
  const time = hours > 0 ? { hours, minutes } : { minutes, seconds: all % 60 }
  const { seconds, longer } = durations()
  return (all < 60 ? seconds : longer)
    .format(time)
    .replace(/\d(?=\p{Script=Han})|\p{Script=Han}(?=\d)/gu, '$& ')
}

const oneDecimal = inEach(
  (language) =>
    new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
)

/** How long a step took, or takes so far where it `goesOn`, such as `318ms`, `4.2s`, `2m 05s` or `3h 12m`. */
export function stepTimeText(ms: number, goesOn: boolean): string {
  if (ms < SECOND_MS && !goesOn) return `${Math.round(ms)}ms`
  if (ms < MINUTE_MS) return `${oneDecimal().format(Math.floor(ms / 100) / 10)}s`
  const seconds = Math.floor(ms / SECOND_MS)
  const minutes = Math.floor(seconds / 60)
  return minutes < 60
    ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/** How long something took, `ms`, or, where it goes on, had taken when it was `since`; both in milliseconds. */
export interface Elapsed {
  ms: number
  since: number | null
}

/** How long something takes so far, told again with each second of it that is over, or, in its first minute, each tenth of one, if `inTenths`. */
export function useElapsed({ ms, since }: Elapsed, inTenths = false): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    let timer: number
    const wait = () => {
      const elapsed = ms + Math.max(0, Date.now() - since)
      const every = inTenths && elapsed < MINUTE_MS ? SECOND_MS / 10 : SECOND_MS
      timer = window.setTimeout(
        () => {
          setNow(Date.now())
          wait()
        },
        every - (elapsed % every),
      )
    }
    wait()
    return () => window.clearTimeout(timer)
  }, [ms, since, inTenths])
  return since === null ? ms : ms + Math.max(0, now - since)
}

/**
 * How long steps took, what several did at once counted once. Those that run
 * go on while the agent works, since `worksSince` at the earliest: it did not
 * while the user was asked something. `null` where it does not work.
 */
export function timeOf(
  steps: readonly Pick<ToolCall, 'status' | 'began' | 'ended'>[],
  worksSince: number | null,
): Elapsed {
  const spans = steps.flatMap(({ status, began, ended }): { from: number; to: number | null }[] => {
    if (began === undefined) return []
    if (ended !== undefined) return [{ from: began, to: ended }]
    const runs = status === 'running' && worksSince !== null
    return runs ? [{ from: Math.max(began, worksSince), to: null }] : []
  })
  const latest = Math.max(...spans.map(({ from, to }) => to ?? from))
  let ms = 0
  let counted = 0
  for (const { from, to } of spans.toSorted((a, b) => a.from - b.from)) {
    const until = to ?? latest
    ms += Math.max(0, until - Math.max(from, counted))
    counted = Math.max(counted, until)
  }
  return { ms, since: spans.some(({ to }) => to === null) ? latest : null }
}

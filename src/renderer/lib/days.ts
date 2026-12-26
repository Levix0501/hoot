import { currentLanguage } from '../../shared/i18n/messages'

const DAY_MS = 24 * 60 * 60_000

/**
 * The start of the day `at` is in, by this computer's clock and time zone,
 * both in milliseconds since the Unix epoch.
 */
export function dayOf(at: number): number {
  return new Date(at).setHours(0, 0, 0, 0)
}

/**
 * What a day is called within a sentence, on the day `today`, each given by
 * its start (see `dayOf`): `yesterday`, `today` or `tomorrow`, or else its
 * date, such as `Tue, Dec 22`, with the year only when it is not this one.
 */
export function dayText(day: number, today: number): string {
  const language = currentLanguage()
  // A day on which the clocks change is an hour shorter or longer.
  const ahead = Math.round((day - today) / DAY_MS)
  if (Math.abs(ahead) < 2) {
    return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(ahead, 'day')
  }
  const sameYear = new Date(day).getFullYear() === new Date(today).getFullYear()
  return new Date(day).toLocaleDateString(language, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

/** A text with its first letter a capital, as at the start of a sentence. */
export function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase(currentLanguage()) + text.slice(1)
}

/**
 * What a list calls a day over what happened on it (see `dayText`), starting
 * with a capital: Today, Yesterday, or before that its date. A day to come,
 * as from before the clock was set back, is today.
 */
export function dayName(day: number, today: number): string {
  return capitalized(dayText(Math.min(day, today), today))
}

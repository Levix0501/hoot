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

/**
 * When something was, as short as says that on the day `today`, given by its
 * start: the time of day, after the day where that is another, such as
 * `Yesterday 6:42 PM` or `Dec 28, 6:42 PM`.
 */
export function momentText(at: number, today: number): string {
  const language = currentLanguage()
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
  const day = dayOf(at)
  if (Math.round((today - day) / DAY_MS) > 1) {
    const sameYear = new Date(day).getFullYear() === new Date(today).getFullYear()
    return new Date(at).toLocaleString(language, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
      ...time,
    })
  }
  const text = new Date(at).toLocaleTimeString(language, time)
  return day < today ? `${dayName(day, today)} ${text}` : text
}

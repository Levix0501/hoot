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
 * What a list calls a day over what happened on it, on the day `today`, each
 * given by its start (see `dayOf`): Today, Yesterday, or before that its date,
 * such as `Tue, Dec 22`, with the year only when it is not this one. A day to
 * come, as from before the clock was set back, is today.
 */
export function dayName(day: number, today: number): string {
  const language = currentLanguage()
  // A day on which the clocks change is an hour shorter or longer.
  const ago = Math.max(0, Math.round((today - day) / DAY_MS))
  const sameYear = new Date(day).getFullYear() === new Date(today).getFullYear()
  const name =
    ago < 2
      ? new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(-ago, 'day')
      : new Date(day).toLocaleDateString(language, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          ...(sameYear ? {} : { year: 'numeric' }),
        })
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1)
}

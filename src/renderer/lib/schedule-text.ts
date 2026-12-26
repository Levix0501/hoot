import { currentLanguage, messages } from '../../shared/i18n/messages'
import { scheduleChoice } from '../../shared/schedule'
import { dayOf, dayText } from './days'

/** The time of day `at` is, such as `9:00 AM`. */
function timeText(at: Date): string {
  return at.toLocaleTimeString(currentLanguage(), { hour: 'numeric', minute: '2-digit' })
}

/** What a day of the week is called, from Sunday, which is 0. */
export function weekdayName(weekday: number): string {
  // The first of 2023 was a Sunday.
  const day = new Date(2023, 0, 1 + weekday)
  return day.toLocaleDateString(currentLanguage(), { weekday: 'long' })
}

/**
 * When a scheduled task runs, such as `Every day at 9:00 AM`: an expression
 * the forms have no frequency for as it is written, and Manual for `null`,
 * one that only runs by hand.
 */
export function scheduleText(schedule: string | null): string {
  const { scheduled } = messages()
  const { frequency, time, weekday, expression } = scheduleChoice(schedule)
  const [hour, minute] = time.split(':').map(Number)
  const at = timeText(new Date(2023, 0, 1, hour, minute))
  switch (frequency) {
    case 'hourly':
      return scheduled.everyHour
    case 'daily':
      return scheduled.everyDay(at)
    case 'weekdays':
      return scheduled.everyWeekday(at)
    case 'weekly':
      return scheduled.everyWeek(weekdayName(weekday), at)
    case 'manual':
      return scheduled.frequencies.manual
    case 'custom':
      return expression
  }
}

/**
 * When something is, within a sentence, on the day `today` (see `dayOf`):
 * its day and its time, such as `tomorrow at 9:00 AM`.
 */
export function whenText(at: number, today: number): string {
  return messages().scheduled.dayAt(dayText(dayOf(at), today), timeText(new Date(at)))
}

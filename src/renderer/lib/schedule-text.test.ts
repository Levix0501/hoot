import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_LANGUAGE } from '../../shared/i18n/languages'
import { setLanguage } from '../../shared/i18n/set-language'
import { scheduleText, weekdayName, whenText } from './schedule-text'

/** A Thursday. */
const today = new Date(2026, 11, 24).getTime()

afterEach(() => setLanguage(DEFAULT_LANGUAGE))

/** Texts of English have a narrow space no one types before AM and PM. */
const plain = (text: string) => text.replaceAll('\u202f', ' ')

describe('scheduleText', () => {
  it('says how often a task runs, and when', () => {
    expect(plain(scheduleText('0 * * * *'))).toBe('Every hour')
    expect(plain(scheduleText('0 9 * * *'))).toBe('Every day at 9:00 AM')
    expect(plain(scheduleText('5 14 * * 1-5'))).toBe('Weekdays at 2:05 PM')
    expect(plain(scheduleText('30 0 * * 0'))).toBe('Every Sunday at 12:30 AM')
    expect(scheduleText(null)).toBe('Manual')
  })

  it('shows an expression that is of no frequency as it is', () => {
    expect(scheduleText('0 9 1 * *')).toBe('0 9 1 * *')
    expect(scheduleText('0 9,18 * * *')).toBe('0 9,18 * * *')
  })

  it("says it as the interface's language does", async () => {
    await setLanguage('zh-CN')
    expect(scheduleText('0 9 * * 1')).toBe('每星期一 9:00')
    await setLanguage('es')
    expect(scheduleText('0 9 * * 1')).toBe('Cada lunes a las 9:00')
    expect(scheduleText('30 1 * * *')).toBe('Todos los días a la 1:30')
    expect(scheduleText('0 13 * * *')).toBe('Todos los días a las 13:00')
  })
})

describe('weekdayName', () => {
  it('names the days from Sunday', () => {
    expect([0, 1, 6].map(weekdayName)).toEqual(['Sunday', 'Monday', 'Saturday'])
  })
})

describe('whenText', () => {
  it('says the day and the time', () => {
    const times = [
      new Date(2026, 11, 24, 9),
      new Date(2026, 11, 25, 0, 5),
      new Date(2026, 11, 28, 18, 30),
    ]
    expect(times.map((time) => plain(whenText(time.getTime(), today)))).toEqual([
      'today at 9:00 AM',
      'tomorrow at 12:05 AM',
      'Mon, Dec 28 at 6:30 PM',
    ])
  })
})

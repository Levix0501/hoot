import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_LANGUAGE } from '../../shared/i18n/languages'
import { setLanguage } from '../../shared/i18n/set-language'
import { dayName, dayOf, dayText, momentText } from './days'

const HOUR = 60 * 60_000

/** A Thursday. */
const today = new Date(2026, 11, 24).getTime()

afterEach(() => setLanguage(DEFAULT_LANGUAGE))

describe('dayOf', () => {
  it("starts the day a time is in at this computer's midnight", () => {
    expect(dayOf(today)).toBe(today)
    expect(dayOf(new Date(2026, 11, 24, 23, 59, 59, 999).getTime())).toBe(today)
    expect(dayOf(today - 1)).toBe(new Date(2026, 11, 23).getTime())
  })
})

describe('dayName', () => {
  it('says today and yesterday, and before that the date', () => {
    expect(dayName(today, today)).toBe('Today')
    expect(dayName(new Date(2026, 11, 23).getTime(), today)).toBe('Yesterday')
    expect(dayName(new Date(2026, 11, 22).getTime(), today)).toBe('Tue, Dec 22')
  })

  it('adds the year to a date in another one', () => {
    expect(dayName(new Date(2025, 11, 22).getTime(), today)).toBe('Mon, Dec 22, 2025')
    // Yesterday is yesterday, also in another year.
    const newYear = new Date(2027, 0, 1).getTime()
    expect(dayName(new Date(2026, 11, 31).getTime(), newYear)).toBe('Yesterday')
  })

  it('goes by days, not hours, where the clocks changed', () => {
    expect(dayName(today - 23 * HOUR, today)).toBe('Yesterday')
    expect(dayName(today - 25 * HOUR, today)).toBe('Yesterday')
  })

  it('says today of a day to come', () => {
    expect(dayName(new Date(2026, 11, 30).getTime(), today)).toBe('Today')
  })

  it("writes them as the interface's language does, each starting with a capital", async () => {
    await setLanguage('zh-CN')
    expect(dayName(today, today)).toBe('今天')
    expect(dayName(new Date(2026, 11, 22).getTime(), today)).toBe('12月22日周二')
    await setLanguage('es')
    expect(dayName(today, today)).toBe('Hoy')
    expect(dayName(new Date(2026, 11, 22).getTime(), today)).toBe('Mar, 22 dic')
  })
})

describe('dayText', () => {
  it('says yesterday, today and tomorrow within a sentence, and else the date', () => {
    const days = [23, 24, 25, 26, 35].map((day) => new Date(2026, 11, day).getTime())
    expect(days.map((day) => dayText(day, today))).toEqual([
      'yesterday',
      'today',
      'tomorrow',
      'Sat, Dec 26',
      'Mon, Jan 4, 2027',
    ])
  })
})

/** What `momentText` says of it today, with plain spaces, which are others before AM and PM. */
function says(at: Date): string {
  return momentText(at.getTime(), today).replace(/\s/g, ' ')
}

describe('momentText', () => {
  it('gives the time of day, after the day where that is not today', () => {
    expect(says(new Date(2026, 11, 24, 10, 5))).toBe('10:05 AM')
    expect(says(new Date(2026, 11, 23, 18, 42))).toBe('Yesterday 6:42 PM')
    expect(says(new Date(2026, 11, 22, 18, 42))).toBe('Dec 22, 6:42 PM')
    expect(says(new Date(2025, 11, 22, 18, 42))).toBe('Dec 22, 2025, 6:42 PM')
  })

  it('takes a time to come, as from before the clock was set back, as one of today', () => {
    expect(says(new Date(2026, 11, 26, 10, 5))).toBe('10:05 AM')
  })

  it("writes it as the interface's language does", async () => {
    await setLanguage('zh-CN')
    expect(says(new Date(2026, 11, 24, 10, 5))).toBe('10:05')
    expect(says(new Date(2026, 11, 23, 18, 42))).toBe('昨天 18:42')
    expect(says(new Date(2026, 11, 22, 18, 42))).toBe('12月22日 18:42')
  })
})

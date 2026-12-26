import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  chosenSchedule,
  dueRunTime,
  FREQUENCIES,
  nextRunTime,
  normalizeSchedule,
  scheduleChoice,
  scheduleProblem,
} from './schedule'

/** A time of this computer's, the month from 1. */
const at = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute).getTime()

// A Saturday.
const NOW = at(2026, 12, 26, 10, 20)

describe('nextRunTime', () => {
  it.each([
    ['every hour', '0 * * * *', at(2026, 12, 26, 11)],
    ['later today', '30 10 * * *', at(2026, 12, 26, 10, 30)],
    ['tomorrow, once today’s time has passed', '0 9 * * *', at(2026, 12, 27, 9)],
    ['on weekdays, after the weekend', '0 9 * * 1-5', at(2026, 12, 28, 9)],
    ['on a day of the week', '15 18 * * 3', at(2026, 12, 30, 18, 15)],
    ['on Sunday, which is 0', '0 9 * * 0', at(2026, 12, 27, 9)],
    ['on Sunday, which is 7', '0 9 * * 7', at(2026, 12, 27, 9)],
    ['by the names of days and months', '0 9 * JAN Mon,fri', at(2027, 1, 1, 9)],
    ['over the end of the year', '0 0 1 * *', at(2027, 1, 1)],
    ['at every second hour', '5 */2 * * *', at(2026, 12, 26, 12, 5)],
    ['within a range of hours, with a step', '0 9-17/4 * * *', at(2026, 12, 26, 13)],
    ['on either the day of the month or of the week', '0 9 1 * 2', at(2026, 12, 29, 9)],
    ['on the next February 29', '0 0 29 2 *', at(2028, 2, 29)],
  ])('finds the next run %s', (_name, schedule, next) => {
    expect(nextRunTime(schedule, NOW)).toBe(next)
  })

  it('leaves out the time it is given', () => {
    expect(nextRunTime('20 10 * * *', NOW)).toBe(at(2026, 12, 27, 10, 20))
    expect(nextRunTime('20 10 * * *', NOW - 1)).toBe(NOW)
  })

  it('never comes on a day no month has, or for what is no schedule', () => {
    expect(nextRunTime('0 0 30 2 *', NOW)).toBeNull()
    expect(nextRunTime('every day', NOW)).toBeNull()
  })
})

describe('dueRunTime', () => {
  it('is the last time since the one before, whatever was missed between', () => {
    expect(dueRunTime('0 * * * *', at(2026, 12, 26, 7), NOW)).toBe(at(2026, 12, 26, 10))
    expect(dueRunTime('0 9 * * *', at(2026, 12, 22, 9), NOW)).toBe(at(2026, 12, 26, 9))
    expect(dueRunTime('0 18 * * 5', at(2026, 12, 20), NOW)).toBe(at(2026, 12, 25, 18))
  })

  it('is none before the first time comes, nor once the last one is over', () => {
    expect(dueRunTime('30 10 * * *', at(2026, 12, 26, 9), NOW)).toBeNull()
    expect(dueRunTime('0 10 * * *', at(2026, 12, 26, 10), NOW)).toBeNull()
    expect(dueRunTime('0 10 * * *', at(2026, 12, 26, 10, 5), NOW)).toBeNull()
  })

  it('comes at its minute', () => {
    expect(dueRunTime('20 10 * * *', NOW - 60_000, NOW)).toBe(NOW)
  })

  it('does not go back more than a week', () => {
    expect(dueRunTime('0 11 19 * *', 0, NOW)).toBe(at(2026, 12, 19, 11))
    expect(dueRunTime('0 10 19 * *', 0, NOW)).toBeNull()
    expect(dueRunTime('0 9 1 * *', 0, NOW)).toBeNull()
  })
})

describe('as the clocks change', () => {
  afterEach(() => void vi.unstubAllEnvs())

  it('runs once, right after the hour that is skipped, and once in the one that comes twice', ({
    skip,
  }) => {
    vi.stubEnv('TZ', 'America/New_York')
    skip(new Date(2027, 0, 1).getTimezoneOffset() !== 300, 'The zone could not be set.')
    // From 2:00 to 3:00 on March 14, 2027.
    const skipped = nextRunTime('30 2 * * *', at(2027, 3, 13, 12))!
    expect(skipped).toBe(at(2027, 3, 14, 3, 30))
    expect(nextRunTime('30 2 * * *', skipped)).toBe(at(2027, 3, 15, 2, 30))
    // From 2:00 back to 1:00 on November 7, 2027.
    const twice = nextRunTime('30 1 * * *', at(2027, 11, 6, 12))!
    expect(twice).toBe(at(2027, 11, 7, 1, 30))
    expect(nextRunTime('30 1 * * *', twice)).toBe(at(2027, 11, 8, 1, 30))
  })
})

describe('scheduleProblem', () => {
  it.each(['0 9 * * *', '  0  9 * *  1-5 ', '59 23 31 12 7', '0 0,12 1-7 jan-mar *'])(
    'takes %s',
    (expression) => {
      expect(scheduleProblem(expression)).toBeNull()
    },
  )

  it.each([
    '',
    '9:00',
    '0 9 * *',
    '0 9 * * * *',
    '60 9 * * *',
    '0 24 * * *',
    '0 9 0 * *',
    '0 9 * 13 *',
    '0 9 * * 8',
    '0 9 * * 5-1',
    '0 9 * * 1-',
    '0 9 * * 1/2',
    '0 */0 * * *',
    '0 9 , * *',
    '0 9 31 2 *',
  ])('refuses %j', (expression) => {
    expect(scheduleProblem(expression)).toBe('invalid')
  })

  it.each(['* 9 * * *', '*/30 * * * *', '0,30 9 * * *', '0-5 9 * * *'])(
    'refuses %s, which runs more than once an hour',
    (expression) => {
      expect(scheduleProblem(expression)).toBe('too-often')
    },
  )

  it('keeps an expression with single spaces', () => {
    expect(normalizeSchedule(' 0   9 * *\t1 ')).toBe('0 9 * * 1')
  })
})

describe('what a form shows of a schedule', () => {
  it.each([
    [null, 'manual', '09:00', 1],
    ['0 * * * *', 'hourly', '09:00', 1],
    ['5 7 * * *', 'daily', '07:05', 1],
    ['30 18 * * 1-5', 'weekdays', '18:30', 1],
    ['30 18 * * mon-fri', 'weekdays', '18:30', 1],
    ['0 9 * * 0', 'weekly', '09:00', 0],
    ['0 9 * * 7', 'weekly', '09:00', 0],
    ['0 21 * * 4', 'weekly', '21:00', 4],
    // What the other frequencies do not say.
    ['15 * * * *', 'custom', '09:00', 1],
    ['0 9,18 * * *', 'custom', '09:00', 1],
    ['0 9 * * 2,4', 'custom', '09:00', 1],
    ['0 9 1 * *', 'custom', '09:00', 1],
    ['0 9 * 1-6 *', 'custom', '09:00', 1],
  ] as const)('reads %j as %s', (schedule, frequency, time, weekday) => {
    expect(scheduleChoice(schedule)).toMatchObject({ frequency, time, weekday })
  })

  it('writes the schedule it read', () => {
    for (const schedule of [
      null,
      '0 * * * *',
      '5 7 * * *',
      '30 18 * * 1-5',
      '0 21 * * 4',
      '0 9,18 * * *',
    ]) {
      expect(chosenSchedule(scheduleChoice(schedule))).toBe(schedule)
    }
  })

  it('writes what is picked, and keeps the rest for when another frequency is', () => {
    const choice = { time: '18:30', weekday: 5, expression: ' 0  9 1 * * ' }
    const written = FREQUENCIES.map((frequency) => chosenSchedule({ ...choice, frequency }))
    expect(written).toEqual([
      null,
      '0 * * * *',
      '30 18 * * *',
      '30 18 * * 1-5',
      '30 18 * * 5',
      '0 9 1 * *',
    ])
  })
})

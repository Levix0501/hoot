/*
 * When a scheduled task runs: a cron expression, whose five fields are the
 * minute, the hour, the day of the month, the month and the day of the week,
 * in the local time of the computer the task runs on. The forms write one
 * from a frequency, a day and a time, and read those back from it.
 */

/** An expression, as what each of its fields stands for. */
interface Cron {
  /** One, as a task runs at most once an hour. */
  minute: number
  /** From the first of the day to the last. */
  hours: readonly number[]
  days: ReadonlySet<number>
  months: ReadonlySet<number>
  /** From Sunday, which is 0. */
  weekdays: ReadonlySet<number>
}

/** Why an expression is no schedule: it is none, or it would run more than once an hour. */
export type ScheduleProblem = 'invalid' | 'too-often'

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const WEEKDAYS = 'sun mon tue wed thu fri sat'.split(' ')

/** One of the parts of a field that commas divide: `*` or a range, either with a step, or a value. */
const FIELD_PART = /^(?:(?:\*|(\w+)-(\w+))(?:\/(\d{1,2}))?|(\w+))$/

/**
 * The values from `min` to `max` a field stands for; `null` when it is not
 * one. `names` are those its first values go by too, such as `mon`.
 */
function fieldValues(
  field: string,
  min: number,
  max: number,
  names: readonly string[] = [],
): Set<number> | null {
  const valueOf = (text: string): number => {
    const named = names.indexOf(text.toLowerCase())
    return named === -1 ? (/^\d{1,2}$/.test(text) ? Number(text) : NaN) : min + named
  }
  const values = new Set<number>()
  for (const part of field.split(',')) {
    const match = FIELD_PART.exec(part)
    if (match === null) return null
    const [, first, last, step = '1', only] = match
    const from = valueOf(only ?? first ?? String(min))
    const to = valueOf(only ?? last ?? String(max))
    const by = Number(step)
    if (!(from >= min && from <= to && to <= max && by > 0)) return null
    for (let value = from; value <= to; value += by) values.add(value)
  }
  return values
}

function parse(expression: string): Cron | ScheduleProblem {
  const [minute = '', hour = '', day = '', month = '', weekday = '', ...rest] = expression
    .trim()
    .split(/\s+/)
  const minutes = fieldValues(minute, 0, 59)
  const hours = fieldValues(hour, 0, 23)
  const days = fieldValues(day, 1, 31)
  const months = fieldValues(month, 1, 12, MONTHS)
  // Sunday is 7 as well.
  const weekdays = fieldValues(weekday, 0, 7, WEEKDAYS)
  if (!minutes || !hours || !days || !months || !weekdays || rest.length > 0) return 'invalid'
  const [only] = minutes
  if (only === undefined || minutes.size > 1) return 'too-often'
  return {
    minute: only,
    hours: [...hours].toSorted((a, b) => a - b),
    days,
    months,
    weekdays: new Set([...weekdays].map((value) => value % 7)),
  }
}

/** The times of day a schedule runs at on the day `ahead` days after the one `date` is in, in order. */
function timesOfDay(cron: Cron, date: Date, ahead: number): number[] {
  const timeAt = (hour: number, minute: number) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() + ahead, hour, minute)
  const day = timeAt(0, 0)
  if (!cron.months.has(day.getMonth() + 1)) return []
  const onDay = cron.days.has(day.getDate())
  const onWeekday = cron.weekdays.has(day.getDay())
  // As cron has it, either will do where both leave days out.
  const either = cron.days.size < 31 && cron.weekdays.size < 7
  if (either ? !onDay && !onWeekday : !onDay || !onWeekday) return []
  return cron.hours.map((hour) => timeAt(hour, cron.minute).getTime())
}

/** The farthest apart two runs are: those of a February 29, around a year such as 2100. */
const MAX_DAYS_APART = 8 * 366

/**
 * When a schedule runs next after `after`, in milliseconds since the Unix
 * epoch; `null` for never, as on a February 30 or for what is no schedule. A
 * time the clocks skip as they go forward comes right after them.
 */
export function nextRunTime(schedule: string, after: number): number | null {
  const cron = parse(schedule)
  if (typeof cron === 'string') return null
  const from = new Date(after)
  for (let ahead = 0; ahead <= MAX_DAYS_APART; ahead++) {
    const time = timesOfDay(cron, from, ahead).find((candidate) => candidate > after)
    if (time !== undefined) return time
  }
  return null
}

/** How many days back a run that was missed is caught up on. */
const CATCH_UP_DAYS = 7

/**
 * The last time up to `now` that a schedule was to run, if that was after
 * `after` and at most a week ago; `null` when nothing is due. Of the runs
 * missed while Hoot was not running, it is the one to catch up on.
 */
export function dueRunTime(schedule: string, after: number, now: number): number | null {
  const cron = parse(schedule)
  if (typeof cron === 'string') return null
  const today = new Date(now)
  const since = Math.max(after, new Date(now).setDate(today.getDate() - CATCH_UP_DAYS))
  for (let back = 0; back <= CATCH_UP_DAYS; back++) {
    const time = timesOfDay(cron, today, -back).findLast((candidate) => candidate <= now)
    if (time !== undefined) return time > since ? time : null
  }
  return null
}

/** Why `expression` is no schedule; `null` when it is one, which runs some day. */
export function scheduleProblem(expression: string): ScheduleProblem | null {
  const cron = parse(expression)
  if (typeof cron === 'string') return cron
  return nextRunTime(expression, Date.now()) === null ? 'invalid' : null
}

/** An expression with its fields one space apart. */
export function normalizeSchedule(expression: string): string {
  return expression.trim().replace(/\s+/g, ' ')
}

/** How often a task runs, as the forms offer it. */
export const FREQUENCIES = ['manual', 'hourly', 'daily', 'weekdays', 'weekly', 'custom'] as const
export type Frequency = (typeof FREQUENCIES)[number]

/** A schedule as a form shows it. */
export interface ScheduleChoice {
  frequency: Frequency
  /** The time of day it runs at, such as `09:00`: daily, on weekdays or weekly. */
  time: string
  /** The day of the week it runs on, from Sunday, which is 0: weekly. */
  weekday: number
  /** The expression, as typed: custom. */
  expression: string
}

/** The schedule a new task starts with: every day at nine. */
export const DEFAULT_SCHEDULE = '0 9 * * *'

const twoDigits = (value: number): string => String(value).padStart(2, '0')

/** How a form shows a schedule, `null` for a task that only runs by hand. */
export function scheduleChoice(schedule: string | null): ScheduleChoice {
  const choice = { time: '09:00', weekday: 1, expression: schedule ?? DEFAULT_SCHEDULE }
  if (schedule === null) return { ...choice, frequency: 'manual' }
  const custom: ScheduleChoice = { ...choice, frequency: 'custom' }
  const cron = parse(schedule)
  if (typeof cron === 'string' || cron.days.size < 31 || cron.months.size < 12) return custom
  const { minute, hours, weekdays } = cron
  if (hours.length === 24 && minute === 0 && weekdays.size === 7) {
    return { ...choice, frequency: 'hourly' }
  }
  const [hour, ...otherHours] = hours
  if (hour === undefined || otherHours.length > 0) return custom
  const time = `${twoDigits(hour)}:${twoDigits(minute)}`
  if (weekdays.size === 7) return { ...choice, frequency: 'daily', time }
  if (weekdays.size === 5 && !weekdays.has(0) && !weekdays.has(6)) {
    return { ...choice, frequency: 'weekdays', time }
  }
  const [weekday, ...otherDays] = weekdays
  if (weekday === undefined || otherDays.length > 0) return custom
  return { ...choice, frequency: 'weekly', time, weekday }
}

/** The schedule a form's choice stands for: `null` for a task that only runs by hand. */
export function chosenSchedule(choice: ScheduleChoice): string | null {
  const [hour = 0, minute = 0] = choice.time.split(':').map(Number)
  switch (choice.frequency) {
    case 'manual':
      return null
    case 'hourly':
      return '0 * * * *'
    case 'daily':
      return `${minute} ${hour} * * *`
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`
    case 'weekly':
      return `${minute} ${hour} * * ${choice.weekday}`
    case 'custom':
      return normalizeSchedule(choice.expression)
  }
}

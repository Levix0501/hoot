import type { ReactNode, RefObject } from 'react'
import {
  chosenSchedule,
  FREQUENCIES,
  nextRunTime,
  scheduleProblem,
  type ScheduleChoice,
} from '../../../shared/schedule'
import { useMessages } from '../../lib/messages'
import { weekdayName, whenText } from '../../lib/schedule-text'
import { cn } from '../../lib/utils'
import { useNow, useToday } from '../time-ago'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

/** The days of the week, from Monday. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]

/** A choice of a few, which `label` names, or else the label of the form for `id`. */
function Choice<Value extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
  triggerRef,
  testId,
}: {
  id?: string
  label?: string
  value: Value
  options: { value: Value; label: string }[]
  onChange(value: Value): void
  triggerRef?: RefObject<HTMLButtonElement | null>
  testId: string
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(picked) => {
        if (picked !== null) onChange(picked)
      }}
    >
      <SelectTrigger ref={triggerRef} id={id} aria-label={label} data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            data-testid={`${testId}-${option.value}`}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * What a cron expression comes to: why it is no schedule, which a blank one
 * says once it is `tried`, or when it runs next, unless it goes by the clock
 * of another computer (`elsewhere`).
 */
function ExpressionNote({
  expression,
  tried,
  elsewhere,
}: {
  expression: string
  tried: boolean
  elsewhere: boolean
}) {
  const t = useMessages()
  const today = useToday()
  const now = useNow()
  const problem = scheduleProblem(expression)
  let note: ReactNode = null
  if (problem === 'too-often') note = t.scheduled.tooOften
  else if (problem === 'invalid') {
    if (tried || expression.trim() !== '') note = t.scheduled.invalidSchedule
  } else if (!elsewhere) {
    const next = nextRunTime(expression, now)
    if (next !== null) note = t.scheduled.nextRun(whenText(next, today))
  }
  return (
    <p
      // As high whatever it says.
      className={cn(
        'min-h-4 text-xs',
        problem === null ? 'text-muted-foreground' : 'text-destructive',
      )}
      aria-live="polite"
      data-testid="schedule-note"
    >
      {note}
    </p>
  )
}

/**
 * When a scheduled task runs, in its form: how often, with the day of the
 * week and the time of day where it has them, or a cron expression.
 */
export function ScheduleFields({
  id,
  value,
  onChange,
  tried,
  elsewhere,
  frequencyRef,
  expressionRef,
}: {
  /** The id of how often, which the form labels. */
  id: string
  value: ScheduleChoice
  onChange(value: ScheduleChoice): void
  /** Whether the form was to be saved, and says what is missing. */
  tried: boolean
  /** Whether the task is another computer's, whose clock it goes by. */
  elsewhere: boolean
  frequencyRef: RefObject<HTMLButtonElement | null>
  expressionRef: RefObject<HTMLInputElement | null>
}) {
  const t = useMessages()
  const { frequency, time, weekday, expression } = value
  const timed = frequency === 'daily' || frequency === 'weekdays' || frequency === 'weekly'
  const flagged = scheduleProblem(expression) !== null && (tried || expression.trim() !== '')
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          id={id}
          value={frequency}
          options={FREQUENCIES.map((each) => ({
            value: each,
            label: t.scheduled.frequencies[each],
          }))}
          onChange={(picked) =>
            onChange({
              ...value,
              frequency: picked,
              // It goes on from the schedule there was.
              ...(picked === 'custom' && { expression: chosenSchedule(value) ?? expression }),
            })
          }
          triggerRef={frequencyRef}
          testId="schedule-frequency"
        />
        {frequency === 'weekly' && (
          <Choice
            label={t.scheduled.weekday}
            value={weekday}
            options={WEEKDAYS.map((day) => ({ value: day, label: weekdayName(day) }))}
            onChange={(picked) => onChange({ ...value, weekday: picked })}
            testId="schedule-weekday"
          />
        )}
        {timed && (
          <Input
            type="time"
            className="w-auto [&::-webkit-calendar-picker-indicator]:hidden"
            value={time}
            onChange={(event) => {
              // Without a value while one of its parts has none.
              if (event.target.value !== '') onChange({ ...value, time: event.target.value })
            }}
            aria-label={t.scheduled.time}
            data-testid="schedule-time"
          />
        )}
        {frequency === 'custom' && (
          <Input
            ref={expressionRef}
            className="w-48 font-mono"
            value={expression}
            maxLength={200}
            onChange={(event) => onChange({ ...value, expression: event.target.value })}
            aria-label={t.scheduled.expression}
            aria-invalid={flagged || undefined}
            autoComplete="off"
            spellCheck={false}
            data-testid="schedule-expression"
          />
        )}
      </div>
      {frequency === 'custom' && (
        <ExpressionNote expression={expression} tried={tried} elsewhere={elsewhere} />
      )}
    </>
  )
}

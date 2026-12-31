import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Switch } from '../ui/switch'
import { SettingsNavToggle } from './settings-frame'

/**
 * A page of the settings as a column in the middle of the dialog's right side,
 * its title large and scrolling along with the rest. The dialog's close button
 * is in the margin beside it; in a narrow dialog, in a row above it, with the
 * button of the list of pages. The pages move to it one by one from
 * `SettingsPageFrame`.
 */
export function SettingsColumn({
  title,
  action,
  testId,
  children,
}: {
  title: string
  /** What the page makes, at the end of its title's line. */
  action?: ReactNode
  testId: string
  children: ReactNode
}) {
  return (
    <div
      className="@container/page-pane flex min-w-0 flex-1 flex-col bg-background"
      data-testid={testId}
    >
      <div className="hidden h-13 shrink-0 items-center pl-3 @max-2xl/settings:flex">
        <SettingsNavToggle />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-stable fade-y-5">
        <div className="@container/page mx-auto w-full max-w-160 px-8 pt-10 pb-5 @max-[600px]/page-pane:px-4 @max-2xl/settings:pt-0">
          <div className="flex items-center justify-between gap-4">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight">{title}</h1>
            {action}
          </div>
          <div className="mt-6 flex flex-col gap-10">{children}</div>
        </div>
      </div>
    </div>
  )
}

/**
 * Settings under a name of their own. What acts on all of them is at the end of
 * the name's line, which is as tall without it.
 */
export function SettingsSection({
  title,
  titleId,
  action,
  testId,
  children,
}: {
  title: string
  /** The id of its name, where its fields are labelled by it before their own. */
  titleId?: string
  action?: ReactNode
  testId?: string
  children: ReactNode
}) {
  const ownId = useId()
  const id = titleId ?? ownId
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id} data-testid={testId}>
      <div className="flex min-h-5 items-center justify-between gap-4">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        {action && <div className="-my-1 shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  )
}

/** Settings that belong together, in a box with a line between each two. */
export function SettingsCard({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <div
      className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card"
      data-testid={testId}
    >
      {children}
    </div>
  )
}

/**
 * A setting in a card: its name, and at the row's end the field it is set in,
 * which goes below the name where there is too little room beside it.
 */
export function SettingsRow({
  label,
  labelId,
  htmlFor,
  status,
  fieldClassName,
  testId,
  children,
}: {
  label: string
  /** The id of its name, which a field is labelled by that takes no `label`. */
  labelId?: string
  /** The id of the field, where it takes one: a press on the name goes to it. */
  htmlFor?: string
  /** How the setting is doing, beside its name, or below it for want of room. */
  status?: ReactNode
  /** The field's width, where it is not that of the others. */
  fieldClassName?: string
  testId?: string
  children: ReactNode
}) {
  const Name = htmlFor === undefined ? 'span' : 'label'
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5" data-testid={testId}>
      <div className="flex min-w-0 flex-1 basis-24 flex-wrap items-center gap-x-3 gap-y-0.5">
        <Name id={labelId} htmlFor={htmlFor} className="min-w-0 text-sm font-medium">
          {label}
        </Name>
        {status}
      </div>
      <div className={cn('w-64 shrink-0 @max-md/page:w-full', fieldClassName)}>{children}</div>
    </div>
  )
}

/** The rows without a field are as tall as those with one, and hold a second line in small text too. */
const ROW = 'flex min-h-15 items-center gap-x-4 gap-y-2.5 px-4 py-2.5'
const ROW_CONTENT = 'flex min-w-0 flex-1 basis-24 items-center gap-3 text-sm font-medium'

/**
 * A row of a card: what it is about, and at its end what can be done with it,
 * which goes below for want of room.
 */
export function SettingsItem({
  action,
  contentClassName,
  testId,
  children,
}: {
  action?: ReactNode
  /** The room kept for what it is about, where that is not as in the others. */
  contentClassName?: string
  testId?: string
  children: ReactNode
}) {
  return (
    <div className={cn(ROW, 'flex-wrap')} data-testid={testId}>
      <div className={cn(ROW_CONTENT, contentClassName)}>{children}</div>
      {action && <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

/** Something to turn on or off, by its switch or a press anywhere on its row. */
export function SettingsSwitch({
  testId,
  children,
  ...props
}: Omit<ComponentProps<typeof Switch>, 'id' | 'children'> & {
  testId: string
  /** What the switch turns. */
  children: ReactNode
}) {
  const id = useId()
  return (
    <label className={cn(ROW, 'cursor-pointer')} htmlFor={id}>
      <span className={ROW_CONTENT}>{children}</span>
      <Switch id={id} data-testid={testId} {...props} />
    </label>
  )
}

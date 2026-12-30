import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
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
  testId,
  children,
}: {
  title: string
  testId: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid={testId}>
      <div className="hidden h-13 shrink-0 items-center pl-3 @max-2xl/settings:flex">
        <SettingsNavToggle />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pl-12 scrollbar-pr-12 fade-y-5 @max-2xl/settings:pl-6 @max-2xl/settings:scrollbar-pr-6">
        <div className="@container/page mx-auto w-full max-w-148 py-5 @max-2xl/settings:pt-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <div className="mt-6 flex flex-col gap-10">{children}</div>
        </div>
      </div>
    </div>
  )
}

/**
 * Settings under a name of their own. What acts on all of them is at the end of
 * the name's line, which stays as tall without it.
 */
export function SettingsSection({
  title,
  titleId,
  action,
  children,
}: {
  title: string
  /** The id of its name, which its fields are labelled by before their own. */
  titleId: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={titleId}>
      <div className="flex h-5 items-center justify-between gap-4">
        <h2 id={titleId} className="text-sm font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Settings that belong together, in a box with a line between each two. */
export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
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
  fieldClassName,
  children,
}: {
  label: string
  /** The id of its name, which the field is labelled by. */
  labelId: string
  /** The field's width, where it is not that of the others. */
  fieldClassName?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
      <span id={labelId} className="min-w-0 flex-1 basis-24 text-sm font-medium">
        {label}
      </span>
      <div className={cn('w-64 shrink-0 @max-md/page:w-full', fieldClassName)}>{children}</div>
    </div>
  )
}

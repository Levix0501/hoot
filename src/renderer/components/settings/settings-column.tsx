import type { ReactNode } from 'react'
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
  children,
}: {
  label: string
  /** The id of its name, which the field is labelled by. */
  labelId: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
      <span id={labelId} className="min-w-0 flex-1 basis-32 text-sm font-medium">
        {label}
      </span>
      <div className="w-64 shrink-0 @max-md/page:w-full">{children}</div>
    </div>
  )
}

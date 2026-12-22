import { useId, type ReactNode } from 'react'

/** A titled box of rows, with what can be done with all of it, if anything, at the title's right end. */
export function Group({
  title,
  action,
  testId,
  children,
}: {
  title: string
  action?: ReactNode
  testId: string
  children: ReactNode
}) {
  const heading = useId()
  return (
    <section className="flex flex-col gap-2" aria-labelledby={heading} data-testid={testId}>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2 id={heading} className="text-sm font-medium">
          {title}
        </h2>
        {action}
      </div>
      <div className="flex flex-col divide-y overflow-hidden rounded-xl border">{children}</div>
    </section>
  )
}

/** Keeps a click or a key on a control of a row from opening the row. */
export function RowControl({ children }: { children: ReactNode }) {
  return (
    <span
      className="inline-flex"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </span>
  )
}

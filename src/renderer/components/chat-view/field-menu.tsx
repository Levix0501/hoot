import type { ReactNode } from 'react'

/** The id of a row in the menu `id`, by its place. */
export function menuRowId(id: string, index: number): string {
  return `${id}-${index}`
}

/** Scrolls a row of the menu into sight. */
function showRow(row: HTMLElement | null): void {
  row?.scrollIntoView({ block: 'nearest' })
}

/** What can be picked for what is typed in a message, over the box that is written in, which it is as wide as. */
export function FieldMenu<Row>({
  id,
  label,
  rows,
  keyOf,
  active,
  onActive,
  onPick,
  children,
  testId,
}: {
  id: string
  label: string
  rows: readonly Row[]
  keyOf: (row: Row) => string
  active: number
  onActive: (index: number) => void
  onPick: (row: Row) => void
  /** What a row shows. */
  children: (row: Row) => ReactNode
  testId: string
}) {
  return (
    <div className="message-surface absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-[1.25rem] [corner-shape:superellipse(1.5)]">
      <div
        id={id}
        role="listbox"
        aria-label={label}
        className="max-h-73 overflow-y-auto px-1.5 fade-y-2 scroll-py-1.5 before:-mb-0.5 after:-mt-0.5 [--fade:var(--message-box)]! [--scrollbar-gutter:8px]"
        data-testid={testId}
      >
        {rows.map((row, index) => (
          <div
            key={keyOf(row)}
            ref={index === active ? showRow : undefined}
            id={menuRowId(id, index)}
            role="option"
            aria-selected={index === active}
            className="relative flex h-8 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[0.8125rem] aria-selected:z-2 aria-selected:bg-accent"
            onMouseMove={() => onActive(index)}
            // The keyboard stays where the message is written.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(row)}
          >
            {children(row)}
          </div>
        ))}
      </div>
    </div>
  )
}

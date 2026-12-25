import type { ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'

/**
 * A panel over the main area, as an issue's is (see `WorkPanel`): as wide as
 * the area and from its top row down to its bottom, whatever it shows, the
 * window dimmed around it. What is around it stays as it was to the pointer,
 * but for the window's drag area, which is gone while the panel is open, so
 * that a press on the top row reaches what closes the panel.
 */
export function AreaPanel({
  testId,
  className,
  ...props
}: ComponentProps<'div'> & { testId: string }) {
  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-40 bg-black/15 dark:bg-black/40"
        data-testid={`${testId}-dim`}
      />
      {/*
        The top row is the window's drag area, where a press goes to the
        system and never reaches the page. This takes it away while the panel
        is open. It comes last in the document, after every drag area, since a
        later one, such as the navigation's, would win over it.
      */}
      {createPortal(
        <div className="pointer-events-none fixed inset-0 [app-region:no-drag]" />,
        document.body,
      )}
      <div
        role="dialog"
        tabIndex={-1}
        className={cn(
          'absolute inset-x-2 top-10 bottom-2 z-50 flex overflow-hidden rounded-xl bg-background shadow-[0_24px_60px_-18px_rgb(0_0_0/0.35),0_8px_20px_-8px_rgb(0_0_0/0.12)] ring-1 ring-foreground/10 outline-none [app-region:no-drag]',
          className,
        )}
        data-testid={testId}
        {...props}
      />
    </>
  )
}

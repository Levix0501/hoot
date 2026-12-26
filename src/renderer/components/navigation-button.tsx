import type { ReactNode } from 'react'
import { Kbd } from './ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/**
 * The buttons of a window's top row, and those above the file panel's tree,
 * have half-strength icons that keep their color while pointed at, over a
 * faint highlight.
 */
export const BUTTON_CLASS =
  'text-foreground/50 hover:bg-foreground/5 hover:text-foreground/50 disabled:opacity-40 dark:hover:bg-foreground/6'

/**
 * One of those buttons with a tooltip below it giving its name and its
 * shortcut, if it has one. The tooltip's trigger wraps the button, so
 * that it also shows while the button is disabled, and keeps the keyboard
 * focus where it is (in a terminal, say) when the button is clicked, as the
 * window's own title bar would.
 */
export function NavigationButton({
  label,
  shortcut,
  children,
}: {
  label: string
  shortcut?: string
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="flex" />}
        onMouseDown={(event) => event.preventDefault()}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={2}>
        {label}
        {shortcut !== undefined && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import type { IconSvgElement } from '@hugeicons/react'
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Kbd } from '../ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import './message-dock.css'

/** The parts of a dock, which what opens in it finds its place by, and the keyboard its way back. */
class DockParts {
  private dock: HTMLElement | null = null

  readonly setDock = (dock: HTMLElement | null) => {
    this.dock = dock
  }

  /** The box, or what stands behind it with what can be picked there. */
  part(name: 'box' | 'start'): Element | null {
    return this.dock?.querySelector(`[data-dock-${name}]`) ?? null
  }

  /** Where a message is written. */
  readonly field = (): HTMLElement | null =>
    this.dock?.querySelector<HTMLElement>('[data-chat-field]') ?? null
}

const Dock = createContext<DockParts | null>(null)

export function useDock(): DockParts {
  const parts = useContext(Dock)
  if (parts === null) throw new Error('This has to be in a dock.')
  return parts
}

/** What is clicked for its own sake, rather than to write. */
const CONTROLS =
  'button, input, textarea, [contenteditable], img, a, [role=listbox], [data-dock-behind]'

/**
 * The end of a page on which a message is written: a box with that, which
 * lies on a tray with what there is to know, and stands before what is
 * `behind` it. A click beside its buttons goes to where the message is
 * written.
 */
export function MessageDock({
  behind,
  tray,
  children,
}: {
  behind?: ReactNode
  tray: ReactNode
  children: ReactNode
}) {
  const [parts] = useState(() => new DockParts())
  const { setDock } = parts
  const onMouseDown = (event: MouseEvent<HTMLElement>) => {
    const { target, currentTarget } = event
    // What opens over it is in it, but elsewhere in the page.
    if (!(target instanceof Element) || !currentTarget.contains(target)) return
    if (event.button !== 0 || target.closest(CONTROLS) !== null) return
    event.preventDefault()
    parts.field()?.focus()
  }
  return (
    <Dock value={parts}>
      <div
        ref={setDock}
        className="message-dock relative"
        onMouseDown={onMouseDown}
        data-chat-composer=""
      >
        <div className="mx-4" data-dock-behind="">
          {behind}
        </div>
        <div className="message-tray absolute inset-x-0 bottom-0" aria-hidden />
        <div className="message-box message-surface relative" data-dock-box="">
          {children}
        </div>
        <div
          className="relative flex h-9 items-center gap-0.5 px-2 text-[0.8125rem]"
          data-testid="chat-tray"
        >
          {tray}
        </div>
      </div>
    </Dock>
  )
}

/** Has the keyboard stay where the message is written as a button is pressed. */
export const KEEPS_KEYBOARD = {
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
}

/** What the controls of a dock look like: quiet, and lit at once under the pointer. */
export const CONTROL =
  'flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 whitespace-nowrap text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 data-popup-open:bg-accent data-popup-open:text-foreground'

/** A button of a dock that is a symbol alone, which its tooltip names, with the keys that do the same, if any do. */
export function SymbolButton({
  icon,
  label,
  keys,
  className,
  iconClassName,
  ...props
}: {
  icon: IconSvgElement
  label: string
  keys?: string
  iconClassName?: string
} & ComponentProps<'button'>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(CONTROL, 'size-7 justify-center px-0', className)}
            aria-label={label}
            {...KEEPS_KEYBOARD}
            {...props}
          />
        }
      >
        <Icon icon={icon} className={cn('size-4', iconClassName)} />
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keys !== undefined && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

/** The look of what opens over a dock: it is made of what the box is. */
export const OVER_BOX = 'message-menu message-surface ring-0'

/**
 * The button of a dock that opens something, and where that opens: over all
 * of the box, so that what is written stays in sight, above the button, or,
 * if it is `wide`, from side to side of the box. What is picked behind the
 * box opens over that (`over`).
 */
export function useOverBox({ wide = false, over = 'box' as 'box' | 'start' } = {}) {
  const button = useRef<HTMLButtonElement>(null)
  const parts = useDock()
  const anchor = useMemo(
    () => () => ({
      contextElement: button.current ?? undefined,
      getBoundingClientRect: () => {
        const at = button.current!.getBoundingClientRect()
        const box = (parts.part(over) ?? button.current!).getBoundingClientRect()
        return wide ? box : new DOMRect(at.left, box.top, at.width, box.height)
      },
    }),
    [parts, wide, over],
  )
  return [button, { anchor, field: parts.field }] as const
}

/** What a popover of a dock shows, over the box (see `useOverBox`), which moves as every popover does. */
export function OverBox({
  place: { anchor, field },
  align = 'end',
  className,
  ...props
}: {
  place: ReturnType<typeof useOverBox>[1]
  align?: 'start' | 'end'
} & PopoverPrimitive.Popup.Props) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        anchor={anchor}
        side="top"
        align={align}
        sideOffset={8}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          className={cn(
            'z-50 flex max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) flex-col text-sm text-popover-foreground outline-hidden duration-100 [--scrollbar-gutter:8px] data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=top]:slide-in-from-bottom-2',
            OVER_BOX,
            className,
          )}
          finalFocus={field}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

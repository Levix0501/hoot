import { CheckListIcon, MagicWand01Icon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useState, type KeyboardEvent } from 'react'
import { isPlanMode, type PlanMode } from '../../../shared/chat-view'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { CONTROL, KEEPS_KEYBOARD, OVER_BOX, useOverBox } from './message-dock'
import { MODE_ICONS, useModeNames } from './plan-reply'

type KnownMode = PlanMode | 'plan'

function isKnownMode(mode: string): mode is KnownMode {
  return (
    mode === 'plan' ||
    mode === 'default' ||
    mode === 'acceptEdits' ||
    mode === 'auto' ||
    mode === 'bypassPermissions'
  )
}

function iconOf(mode: string): IconSvgElement {
  if (mode === 'plan') return CheckListIcon
  if (mode === 'build') return PencilEdit02Icon
  return isPlanMode(mode) ? MODE_ICONS[mode] : MagicWand01Icon
}

function labelOf(mode: string, names: Readonly<Record<KnownMode, string>>): string {
  if (isKnownMode(mode)) return names[mode]
  return mode.charAt(0).toUpperCase() + mode.slice(1)
}

/** The next mode in the list, wrapping around to the first; `null` when fewer than two exist. */
export function nextMode(modes: readonly string[], current: string | null): string | null {
  if (modes.length < 2) return null
  const index = current === null ? -1 : modes.indexOf(current)
  return modes[(index + 1) % modes.length] ?? null
}

/**
 * The permission mode (or OpenCode agent) selector in the composer bar.
 * Opens above the message box and accepts digit keys 1–9 while open.
 */
export function ModeMenu({
  mode,
  modes,
  onPick,
  className,
}: {
  mode: string | null
  modes: readonly string[]
  onPick: (mode: string) => void
  className?: string
}) {
  const { modeNotes } = useMessages().chatView
  const names = useModeNames()
  const [open, setOpen] = useState(false)
  const [button, { anchor, field }] = useOverBox()

  if (modes.length === 0) return null
  const active = mode ?? modes[0]!
  const activeLabel = labelOf(active, names)

  const onKeyDown = (event: KeyboardEvent) => {
    if (!/^[1-9]$/.test(event.key)) return
    const picked = modes[Number(event.key) - 1]
    if (picked === undefined) return
    event.preventDefault()
    onPick(picked)
    setOpen(false)
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        ref={button}
        className={cn(CONTROL, 'h-7 rounded-full px-2.5', className)}
        aria-label={activeLabel}
        data-testid="chat-mode"
        {...KEEPS_KEYBOARD}
      >
        <Icon icon={iconOf(active)} className="size-3.5" />
        <span className="@max-[28rem]/message:hidden">{activeLabel}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        anchor={anchor}
        side="top"
        align="start"
        sideOffset={8}
        className={cn('w-auto max-w-80 min-w-64', OVER_BOX)}
        finalFocus={field}
        onKeyDown={onKeyDown}
        data-testid="chat-mode-menu"
      >
        <DropdownMenuRadioGroup value={active} onValueChange={(value) => onPick(String(value))}>
          {modes.map((each, index) => {
            const note = isKnownMode(each) ? modeNotes[each] : null
            return (
              <DropdownMenuRadioItem
                key={each}
                value={each}
                closeOnClick
                className="items-start gap-2 rounded-lg py-1.5 pr-9 *:data-[slot=dropdown-menu-radio-item-indicator]:top-2"
              >
                <Icon icon={iconOf(each)} className="mt-0.5 text-muted-foreground" />
                <span className="flex min-w-0 flex-col">
                  {labelOf(each, names)}
                  {note !== null && (
                    <span className="text-xs text-pretty text-muted-foreground!">{note}</span>
                  )}
                </span>
                {each !== active && index < 9 && (
                  <span className="absolute top-1.75 right-2 w-4 text-center text-xs text-muted-foreground/70!">
                    {index + 1}
                  </span>
                )}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

import type { ComponentType, ReactNode } from 'react'
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from './ui/context-menu'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './ui/dropdown-menu'

/**
 * The parts a menu of a sidebar row is made of: those of its `⋯` menu, or of
 * its context menu, which list the same items.
 */
export interface MenuParts {
  Item: ComponentType<{
    children?: ReactNode
    variant?: 'default' | 'destructive'
    disabled?: boolean
    onClick?: () => void
    'data-testid'?: string
  }>
  Separator: ComponentType
  /** Items under a label, which names what they do. */
  Group: ComponentType<{ children?: ReactNode }>
  Label: ComponentType<{ children?: ReactNode }>
  Sub: ComponentType<{ children?: ReactNode }>
  SubTrigger: ComponentType<{
    children?: ReactNode
    className?: string
    'data-variant'?: 'destructive'
    'data-testid'?: string
  }>
  SubContent: ComponentType<{ children?: ReactNode; className?: string }>
}

/**
 * The look of a submenu's trigger that leads to something destructive: red
 * like a destructive item, its icons too, as one marked `data-variant` is.
 */
export const DESTRUCTIVE_SUB_TRIGGER =
  'text-destructive focus:bg-destructive/10 focus:text-destructive data-open:bg-destructive/10 data-open:text-destructive data-popup-open:bg-destructive/10 data-popup-open:text-destructive dark:focus:bg-destructive/20 dark:data-open:bg-destructive/20 dark:data-popup-open:bg-destructive/20'

export const dropdownMenuParts: MenuParts = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Group: DropdownMenuGroup,
  Label: DropdownMenuLabel,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
}

export const contextMenuParts: MenuParts = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Group: ContextMenuGroup,
  Label: ContextMenuLabel,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
}

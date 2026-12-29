import { SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { createContext, useContext, type ReactNode, type RefObject } from 'react'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Button } from '../ui/button'

interface SettingsDialogContextValue {
  /** Container inside the settings dialog that hosts contained slide-over panels. */
  panelContainer: RefObject<HTMLDivElement | null>
  /** Opens or toggles the settings navigation drawer when the dialog is narrow. */
  toggleNav: () => void
}

export const SettingsDialogContext = createContext<SettingsDialogContextValue | null>(null)

/** Returns the container ref inside the settings dialog for contained side panels. */
export function useSettingsPanelContainer(): RefObject<HTMLDivElement | null> | undefined {
  return useContext(SettingsDialogContext)?.panelContainer
}

/** Toggles the settings navigation drawer when the dialog is too narrow to dock it. */
export function SettingsNavToggle() {
  const t = useMessages()
  const context = useContext(SettingsDialogContext)
  if (context === null) return null
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="hidden text-muted-foreground @max-2xl/settings:inline-flex"
      aria-label={t.sidebar.settings}
      onClick={context.toggleNav}
      data-testid="settings-nav-toggle"
    >
      <Icon icon={SidebarLeftIcon} />
    </Button>
  )
}

/**
 * Shared frame for standard settings pages inside the settings dialog: a fixed
 * header with the page title and optional right-aligned actions (leaving room
 * for the dialog's close button), above a scrollable content column.
 */
export function SettingsPageFrame({
  title,
  action,
  testId,
  contentClassName,
  children,
}: {
  title: string
  action?: ReactNode
  testId: string
  contentClassName?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid={testId}>
      <header className="flex h-13 shrink-0 items-center gap-2 border-b pr-12 pl-6 @max-2xl/settings:pl-3">
        <SettingsNavToggle />
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h1>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pl-6 scrollbar-pr-6">
        <div
          className={cn('@container/page flex w-full flex-col gap-6 pt-5 pb-8', contentClassName)}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

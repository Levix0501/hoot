import { ArchiveIcon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { useAppStore, type UiSession } from '../store/app-store'
import { Icon } from './icon'
import { FIRST_BUTTON } from './place-row'
import { SidebarMenuAction } from './ui/sidebar'

/**
 * The close button of an open session's row in the sidebar, at its right end:
 * it shows while the pointer is on the row or the keyboard focus in it, and
 * closes the session, its agent with it, where its tab's close button closes
 * the tab alone. `name` is the session's, as its row shows it.
 */
export function SessionCloseButton({
  session,
  name,
  className,
  testId,
}: {
  session: UiSession
  name: string
  className?: string
  testId: string
}) {
  const t = useMessages()
  const requestCloseSession = useAppStore((state) => state.requestCloseSession)
  return (
    <SidebarMenuAction
      showOnHover
      // The button pointed at stands out on the highlighted row. In the middle
      // of a row 30px high: 1px higher than shadcn puts the actions of a row.
      className={cn(
        'top-1.25 hover:bg-sidebar-foreground/10 peer-data-[size=default]/menu-button:top-1.25',
        className,
      )}
      // Pressing it leaves the keyboard focus where it is, as in a terminal.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => requestCloseSession(session.id)}
      aria-label={t.sessions.closeNamed(name)}
      // Its label names the session.
      data-user-text=""
      data-testid={testId}
    >
      <Icon icon={Cancel01Icon} />
    </SidebarMenuAction>
  )
}

/**
 * The archive button of a saved session's row in the sidebar: it shows while
 * the pointer is on the row or the keyboard focus in it, left of the close
 * button while the session is open, and archives the session at once, with a
 * toast that can undo it. `name` is the session's, as its row shows it.
 */
export function SessionArchiveButton({
  id,
  name,
  open,
  className,
  testId,
}: {
  id: string
  name: string
  open: boolean
  className?: string
  testId: string
}) {
  const t = useMessages()
  const archiveSession = useAppStore((state) => state.archiveSession)
  return (
    <SidebarMenuAction
      showOnHover
      className={cn(
        'top-1.25 hover:bg-sidebar-foreground/10 peer-data-[size=default]/menu-button:top-1.25',
        open && FIRST_BUTTON,
        className,
      )}
      // Pressing it leaves the keyboard focus where it is, as in a terminal.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void archiveSession(id)}
      aria-label={t.sessions.archiveNamed(name)}
      // Its label names the session.
      data-user-text=""
      data-testid={testId}
    >
      <Icon icon={ArchiveIcon} />
    </SidebarMenuAction>
  )
}

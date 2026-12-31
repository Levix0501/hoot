import { ComputerTerminal01Icon, GitBranchIcon } from '@hugeicons/core-free-icons'
import { useMessages } from '../../lib/messages'
import { formatModShortcut } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { placeBranch, useAppStore, type UiSession } from '../../store/app-store'
import { showChat } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { ReviewCounts, useWorktreeChanges } from '../tasks/work-changes'
import { CONTROL, KEEPS_KEYBOARD, SymbolButton } from './message-dock'
import { Usage } from './usage'

/** The branch a session works on; in a worktree, with how many lines were added and removed there, which a click shows. */
function Branch({ session: { projectRoot, worktreePath } }: { session: UiSession }) {
  const branch = useAppStore((state) => placeBranch(state, projectRoot, worktreePath))
  const showChanges = useAppStore((state) => state.showChanges)
  const files = useWorktreeChanges(projectRoot, worktreePath)
  if (branch === null) return null
  const name = (
    <>
      <Icon icon={GitBranchIcon} className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{branch}</span>
    </>
  )
  if (worktreePath === null) {
    return (
      <span
        className="flex h-7 min-w-0 items-center gap-1.5 px-2.5 text-muted-foreground"
        data-testid="chat-branch"
      >
        {name}
      </span>
    )
  }
  return (
    <button
      type="button"
      className={cn(CONTROL, 'min-w-0 shrink')}
      onClick={() => showChanges(projectRoot, worktreePath)}
      data-testid="chat-branch"
      {...KEEPS_KEYBOARD}
    >
      {name}
      {files !== null && <ReviewCounts files={files} />}
    </button>
  )
}

/** What there is to know of a session, under the box a message to its agent is written in, and the way to its terminal. */
export function SessionTray({ session }: { session: UiSession }) {
  const { chatView } = useMessages()
  return (
    <>
      <Branch session={session} />
      <span className="flex-1" />
      <Usage session={session} />
      <SymbolButton
        icon={ComputerTerminal01Icon}
        label={chatView.showTerminal}
        keys={formatModShortcut({ shift: true, key: 'J' })}
        onClick={() => showChat(session.id, false)}
        data-testid="chat-to-terminal"
      />
    </>
  )
}

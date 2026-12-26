import { cloneElement, type ReactElement } from 'react'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'

/**
 * Done for a worktree whose work is merged, in the place of its Merge,
 * `trigger` holding the word: the issue it is for is done, and the worktree
 * is deleted (see `deleteWorktree`).
 */
export function DoneButton({
  projectRoot,
  worktreePath,
  trigger,
}: {
  projectRoot: string
  worktreePath: string
  trigger: ReactElement<Record<string, unknown>>
}) {
  const t = useMessages()
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  const finish = () => void deleteWorktree(projectRoot, worktreePath, 'done')
  return cloneElement(trigger, { onClick: finish }, t.worktrees.done)
}

import { ArrowDown01Icon, ArrowUpRight01Icon, FileDiffIcon } from '@hugeicons/core-free-icons'
import { useState, type MouseEvent } from 'react'
import { useMessages } from '../../lib/messages'
import { TEXT_COLORS } from '../../lib/text-colors'
import type { TurnChangedFile, TurnChanges } from '../../lib/turn-changes'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { LineCounts } from '../tasks/work-changes'
import { Button } from '../ui/button'
import { useArrival } from './arrivals'
import { useChatSession } from './chat-session'

/** Maximum number of file rows shown before collapsing the remainder behind an expand row. */
const COLLAPSED_LIMIT = 3

function FileCounts({
  added,
  removed,
  className,
}: {
  added: number
  removed: number
  className?: string
}) {
  if (added === 0 && removed === 0) return null
  return <LineCounts added={added} removed={removed} className={cn('text-xs', className)} />
}

function FileRow({
  file,
  interactive,
  onClick,
}: {
  file: TurnChangedFile
  interactive: boolean
  onClick: (event: MouseEvent) => void
}) {
  const content = (
    <>
      <span className="flex min-w-0 flex-1 items-center" data-user-text="">
        {file.oldPath !== null && (
          <span className="min-w-0 truncate text-muted-foreground">{file.oldPath} → </span>
        )}
        {file.folder !== '' && (
          <span className="min-w-0 truncate text-muted-foreground">{file.folder}/</span>
        )}
        <span
          className={cn(
            'max-w-full shrink-0 truncate',
            file.kind === 'deleted'
              ? cn(TEXT_COLORS.destructive, 'line-through decoration-destructive/60')
              : 'text-foreground',
          )}
        >
          {file.name}
        </span>
      </span>
      <FileCounts added={file.added} removed={file.removed} />
    </>
  )

  if (!interactive) {
    return (
      <div
        className="flex h-9 w-full items-center gap-2 bg-card px-4 text-left text-[0.8125rem]"
        data-testid="chat-turn-changes-file"
        data-path={file.path}
      >
        {content}
      </div>
    )
  }

  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="flex h-9 w-full items-center gap-2 bg-card px-4 text-left text-[0.8125rem] outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      data-opens-right=""
      data-testid="chat-turn-changes-file"
      data-path={file.path}
    >
      {content}
    </button>
  )
}

/**
 * Compact end-of-turn summary card aggregating every file created, edited,
 * renamed, or deleted during a single assistant turn. Clicking jumps to the
 * right-side Changes panel (or source file in non-worktree sessions).
 */
export function TurnChangesCard({ turn }: { turn: TurnChanges }) {
  const {
    chatView: { turnChanges: words },
  } = useMessages()
  const { id: sessionId } = useChatSession()
  const session = useAppStore(
    (state) => state.sessions.find((each) => each.id === sessionId) ?? null,
  )
  const showChanges = useAppStore((state) => state.showChanges)
  const openNamedFile = useAppStore((state) => state.openNamedFile)
  const [expanded, setExpanded] = useState(false)

  const single = turn.files.length === 1 ? turn.files[0]! : null
  const hasWorktree = session?.worktreePath != null
  const headerCanOpenFile = !hasWorktree && single !== null && single.kind !== 'deleted'
  const headerClickable = hasWorktree || headerCanOpenFile
  const actionLabel = hasWorktree ? words.viewChanges : words.openFile

  const openFile = (file: TurnChangedFile) => {
    if (file.kind === 'deleted') return
    void openNamedFile(sessionId, file.fullPath)
  }

  const openInChanges = (filePath?: string) => {
    if (session?.worktreePath == null) return
    showChanges(session.projectRoot, session.worktreePath, filePath)
  }

  const handleHeaderClick = (event: MouseEvent) => {
    if (!headerClickable) return
    if (hasWorktree) {
      if ((event.metaKey || event.ctrlKey) && single !== null && single.kind !== 'deleted') {
        openFile(single)
      } else {
        openInChanges(single?.path)
      }
      return
    }
    if (single !== null) openFile(single)
  }

  const handleRowClick = (file: TurnChangedFile, event: MouseEvent) => {
    if (hasWorktree) {
      if ((event.metaKey || event.ctrlKey) && file.kind !== 'deleted') openFile(file)
      else openInChanges(file.path)
      return
    }
    openFile(file)
  }

  const title =
    single === null
      ? words.editedFiles(turn.files.length)
      : single.kind === 'created'
        ? words.createdFile(single.name)
        : single.kind === 'deleted'
          ? words.deletedFile(single.name)
          : words.editedFile(single.name)

  const hasCounts = turn.added > 0 || turn.removed > 0
  const visible = expanded ? turn.files : turn.files.slice(0, COLLAPSED_LIMIT)
  const moreCount = Math.max(0, turn.files.length - COLLAPSED_LIMIT)

  return (
    <div
      ref={useArrival(turn.id)}
      className="overflow-hidden rounded-[10px] border bg-card shadow-xs/5"
      data-chat-apart=""
      data-testid="chat-turn-changes"
    >
      <div className="group/turn-changes-head relative flex flex-wrap items-center">
        {headerClickable && (
          <button
            type="button"
            aria-label={actionLabel}
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleHeaderClick}
            className="absolute inset-0 bg-transparent outline-none group-hover/turn-changes-head:bg-accent/35 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
            data-opens-right=""
            data-testid="chat-turn-changes-header"
          />
        )}

        <div className="pointer-events-none relative z-10 flex min-w-0 flex-auto items-center gap-3 py-2.5 pr-3 pl-3.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
            <Icon icon={FileDiffIcon} className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span
              className="truncate text-[0.8125rem] font-medium text-foreground"
              data-user-text=""
            >
              {title}
            </span>
            {(hasCounts || headerClickable) && (
              <span className="inline-grid items-center text-xs">
                <span
                  className={cn(
                    'col-start-1 row-start-1',
                    headerClickable && 'group-hover/turn-changes-head:invisible',
                  )}
                >
                  <FileCounts added={turn.added} removed={turn.removed} />
                </span>
                {headerClickable && (
                  <span className="invisible col-start-1 row-start-1 inline-flex items-center gap-1 text-muted-foreground group-hover/turn-changes-head:visible">
                    <span>{actionLabel}</span>
                    <Icon icon={ArrowUpRight01Icon} className="size-3" />
                  </span>
                )}
              </span>
            )}
          </div>
        </div>

        {headerClickable && (
          <div className="relative z-10 my-2 mr-3 ml-auto flex shrink-0 items-center">
            <Button
              size="xs"
              variant="outline"
              className="h-7 rounded-md px-2.5 text-xs font-medium transition-none"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation()
                handleHeaderClick(event)
              }}
              data-opens-right=""
              data-testid="chat-turn-changes-action"
            >
              {actionLabel}
            </Button>
          </div>
        )}
      </div>

      {turn.files.length > 1 && (
        <div className="flex flex-col divide-y divide-border/50 border-t">
          {visible.map((file) => (
            <FileRow
              key={file.path}
              file={file}
              interactive={hasWorktree || file.kind !== 'deleted'}
              onClick={(event) => handleRowClick(file, event)}
            />
          ))}
          {moreCount > 0 && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
              className="flex h-9 w-full items-center gap-2 px-4 text-left text-[0.8125rem] text-foreground outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
              data-testid="chat-turn-changes-more"
            >
              <span>{expanded ? words.collapseFiles : words.showMoreFiles(moreCount)}</span>
              <Icon
                icon={ArrowDown01Icon}
                className={cn(
                  'size-3.5 text-muted-foreground transition-[rotate] duration-200 motion-reduce:transition-none',
                  expanded && 'rotate-180',
                )}
              />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

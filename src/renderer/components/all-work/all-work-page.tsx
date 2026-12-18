import './all-work.css'
import { useRef, useState, type DragEvent } from 'react'
import { cn } from '../../lib/utils'
import { useIssueChat } from '../../store/issue-chat-store'
import { useTopRowInset } from '../window-navigation'
import { focusChat, MediaPreview } from './chat-parts'
import { IssueChat } from './issue-chat'
import { addToManualIssue } from './manual-issue'
import { SideToggle, WorkList } from './work-list'

/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

/**
 * The All work page: on its left the chat where needs are said and become
 * issues (see `IssueChat`), on its right the work they became (see
 * `WorkList`); where the page has no room for both, one of them, with a
 * button in its top row that shows the other. Files dropped anywhere on it
 * go to the message being written, which tints it under its top row while
 * they are dragged over it, or, while an issue is written by hand, into its
 * description.
 */
export function AllWorkPage() {
  const inset = useTopRowInset()
  const tinted = useIssueChat((state) => state.dragging && state.mode === 'agent')
  // The side shown where the page has room for one only.
  const [side, setSide] = useState<'chat' | 'work'>('chat')
  // Entering a child counts too, and leaving one; the drag left the page once they even out.
  const depth = useRef(0)
  return (
    <div
      className="@container/all-work relative flex min-h-0 flex-1 bg-background text-foreground"
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return
        depth.current += 1
        useIssueChat.getState().setDragging(true)
      }}
      onDragOver={(event) => {
        if (carriesFiles(event)) event.preventDefault()
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) useIssueChat.getState().setDragging(false)
      }}
      // Before the descriptions on the page, which would take the files they
      // do not show as text. They leave alone a drop whose default is
      // prevented, and it still reaches them, so that their drop cursors go.
      onDropCapture={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        depth.current = 0
        const { mode, setDragging, attach } = useIssueChat.getState()
        setDragging(false)
        setSide('chat')
        const files = Array.from(event.dataTransfer.files)
        if (mode === 'manual') {
          // Where they were dropped on the description, else at its end.
          addToManualIssue(files, { x: event.clientX, y: event.clientY })
          return
        }
        void attach(files)
        requestAnimationFrame(focusChat)
      }}
      data-testid="all-work-page"
    >
      <IssueChat
        inset={inset}
        className={cn(side === 'work' && '@max-[860px]/all-work:hidden')}
        top={<SideToggle to="work" onClick={() => setSide('work')} />}
      />
      <WorkList
        className={cn(
          'w-1/2 max-w-[36rem] min-w-[24rem] shrink-0 border-l',
          side === 'chat'
            ? '@max-[860px]/all-work:hidden'
            : '@max-[860px]/all-work:w-full @max-[860px]/all-work:max-w-none @max-[860px]/all-work:min-w-0 @max-[860px]/all-work:border-l-0',
        )}
        top={<SideToggle to="chat" onClick={() => setSide('chat')} />}
      />
      {tinted && (
        <div
          className="pointer-events-none absolute inset-x-0 top-11.5 bottom-0 z-40 bg-ring/12 dark:bg-ring/18"
          data-testid="chat-drop-tint"
        />
      )}
      <MediaPreview />
    </div>
  )
}

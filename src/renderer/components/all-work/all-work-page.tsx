import './all-work.css'
import { useRef, type DragEvent } from 'react'
import { useIssueChat } from '../../store/issue-chat-store'
import { useTopRowInset } from '../window-navigation'
import { focusChat, MediaPreview } from './chat-parts'
import { IssueChat } from './issue-chat'

/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

/**
 * The All work page: on its left the chat where needs are said and become
 * issues (see `IssueChat`); its right half is kept for the work itself, and
 * gives way to the chat where the page has no room for both. Files dropped
 * anywhere on it go to the message being written.
 */
export function AllWorkPage() {
  const inset = useTopRowInset()
  // Entering a child counts too, and leaving one; the drag left the page once they even out.
  const depth = useRef(0)
  return (
    <div
      className="@container/all-work flex min-h-0 flex-1 bg-background text-foreground"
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
      // Before the description of an issue written by hand, which would take them as text.
      onDropCapture={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        event.stopPropagation()
        depth.current = 0
        const { setDragging, attach } = useIssueChat.getState()
        setDragging(false)
        void attach(Array.from(event.dataTransfer.files))
        requestAnimationFrame(focusChat)
      }}
      data-testid="all-work-page"
    >
      <IssueChat inset={inset} />
      <section
        aria-hidden
        className="w-1/2 max-w-[36rem] min-w-[24rem] shrink-0 border-l @max-[860px]/all-work:hidden"
        data-testid="all-work-reserved"
      >
        {/* The page's part of the window's top row over it, which drags the window. */}
        <div className="h-11.5 [app-region:drag]" />
      </section>
      <MediaPreview />
    </div>
  )
}

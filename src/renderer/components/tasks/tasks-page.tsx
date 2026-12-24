import './tasks.css'
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { cn } from '../../lib/utils'
import { useIssueChat, type ChatWay } from '../../store/issue-chat-store'
import { showChanges, useReview } from '../../store/review-store'
import type { WorkItem } from '../../store/work-items'
import { useTopRowInset } from '../window-navigation'
import { CHANGES_PANEL } from './changes-panel'
import { focusChat, MediaPreview } from './chat-parts'
import { IssueChat } from './issue-chat'
import { dropOnManualIssue } from './manual-issue'
import type { Box } from './panel-place'
import { SideToggle, WorkList, type OpenWork } from './work-list'
import { rowBoxIn, WORK_PANEL, WorkPanel } from './work-panel'

/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

/**
 * Whether a drag of files is the page's: one over an issue's panel is what
 * it is over, as the agent's terminal or the issue's description, and one
 * over an issue's changes is none.
 */
const pageDrag = (event: DragEvent): boolean =>
  carriesFiles(event) &&
  !(
    event.target instanceof Element &&
    event.target.closest(`[${WORK_PANEL}], [${CHANGES_PANEL}]`) !== null
  )

/** Where files dragged over `target` would go: into the issue written by hand, else to the agent. */
const dropWay = (target: EventTarget | null): ChatWay =>
  target instanceof Element && target.closest('[data-way=manual]') !== null ? 'manual' : 'agent'

/** Shows an issue's changes over the page, from its row's Review or its menu's. */
const openReview = (item: WorkItem) => showChanges(item.issue.id)

/**
 * The Tasks page: on its left the chat where needs are said and become
 * issues (see `IssueChat`), on its right all of this computer's issues (see
 * `WorkList`); where the page has no room for both, one of them, with a
 * button in its top row that shows the other. A click on an issue's row of
 * the work list opens the issue's panel over the page (see `WorkPanel`),
 * Review on its row or in its menu its changes over the main area (see
 * `ChangesPanel`), as the sidebar's Review does; one shows at a time.
 * Files dropped on the issue written by hand go into its description;
 * anywhere else but the panel, to the message being written, which tints the
 * page under its top row while they are dragged there.
 */
export function TasksPage() {
  const inset = useTopRowInset()
  const tinted = useIssueChat((state) => state.dragging === 'agent')
  const pageRef = useRef<HTMLDivElement>(null)
  // The side shown where the page has room for one only.
  const [side, setSide] = useState<'chat' | 'work'>('chat')
  // The issue whose panel is open, and where its row was as it opened.
  const [panel, setPanel] = useState<{ issueId: number; from: Box } | null>(null)
  const closePanel = useCallback(() => setPanel(null), [])
  // Changes shown over the page, from anywhere, close the panel.
  useEffect(
    () =>
      useReview.subscribe((state) => {
        if (state.issueId !== null) setPanel(null)
      }),
    [],
  )
  const openPanel = useCallback<OpenWork>((issueId, row) => {
    const page = pageRef.current
    if (page === null) return
    showChanges(null)
    setPanel({ issueId, from: rowBoxIn(row, page) })
  }, [])
  // Entering a child counts too, and leaving one; the drag left the page once they even out.
  const depth = useRef(0)
  return (
    <div
      ref={pageRef}
      className="@container/tasks relative flex min-h-0 flex-1 bg-background text-foreground"
      onDragEnter={(event) => {
        if (!pageDrag(event)) return
        depth.current += 1
        useIssueChat.getState().setDragging(dropWay(event.target))
      }}
      onDragOver={(event) => {
        if (!pageDrag(event)) return
        event.preventDefault()
        useIssueChat.getState().setDragging(dropWay(event.target))
      }}
      onDragLeave={(event) => {
        if (!pageDrag(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) useIssueChat.getState().setDragging(null)
      }}
      // Before the descriptions on the page, which would take the files they
      // do not show as text. They leave alone a drop whose default is
      // prevented, and it still reaches them, so that their drop cursors go.
      onDropCapture={(event) => {
        if (!pageDrag(event)) return
        event.preventDefault()
        depth.current = 0
        const { setDragging, attach } = useIssueChat.getState()
        setDragging(null)
        setSide('chat')
        // As a press there would, the drop closes the panel open over the page.
        setPanel(null)
        showChanges(null)
        const files = Array.from(event.dataTransfer.files)
        if (dropWay(event.target) === 'manual') {
          dropOnManualIssue(files, { x: event.clientX, y: event.clientY })
          return
        }
        void attach(files)
        requestAnimationFrame(focusChat)
      }}
      data-testid="tasks-page"
    >
      <IssueChat
        inset={inset}
        className={cn(side === 'work' && '@max-[860px]/tasks:hidden')}
        top={<SideToggle to="work" onClick={() => setSide('work')} />}
      />
      <WorkList
        className={cn(
          'w-1/2 shrink-0 border-l',
          side === 'chat'
            ? '@max-[860px]/tasks:hidden'
            : '@max-[860px]/tasks:w-full @max-[860px]/tasks:border-l-0',
        )}
        top={<SideToggle to="chat" onClick={() => setSide('chat')} />}
        onOpen={openPanel}
        onReview={openReview}
      />
      {panel !== null && (
        <WorkPanel
          key={panel.issueId}
          issueId={panel.issueId}
          from={panel.from}
          onClose={closePanel}
        />
      )}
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

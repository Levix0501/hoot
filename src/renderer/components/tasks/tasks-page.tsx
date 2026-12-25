import './tasks.css'
import { useRef, type DragEvent } from 'react'
import { useAppStore } from '../../store/app-store'
import { useIssueChat, type ChatWay } from '../../store/issue-chat-store'
import { showChanges } from '../../store/review-store'
import type { WorkItem } from '../../store/work-items'
import { AutoStartMenu } from './auto-start-menu'
import { focusChat, MediaPreview } from './chat-parts'
import { IssueChat, NewConversationButton } from './issue-chat'
import { dropOnManualIssue } from './manual-issue'
import { SideToggle, WorkList } from './work-list'

/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

/** Where files dragged over `target` would go: into the issue written by hand, else to the agent. */
const dropWay = (target: EventTarget | null): ChatWay =>
  target instanceof Element && target.closest('[data-way=manual]') !== null ? 'manual' : 'agent'

/** Opens an issue's panel over the page, in place of changes shown there. */
const openPanel = (issueId: number) => {
  showChanges(null)
  useAppStore.getState().setWorkPanelIssue(issueId)
}

/** Shows an issue's changes over the page, from its row's Review or its menu's. */
const openReview = (item: WorkItem) => showChanges(item.issue.id)

/** The id of the project with the root `root`, one of this computer's; `null` once it is gone. */
const useProjectId = (root: string): number | null =>
  useAppStore((state) => state.projects.find((project) => project.root === root)?.id ?? null)

/** Whether the Tasks page of the project `root` shows the chat in place of its list. */
const useWriting = (root: string): boolean => useIssueChat((state) => state.shownIn === root)

/**
 * What the Tasks page has at the end of its row of tabs: over the list, what
 * sets how many issues the queue starts by itself (see `AutoStartMenu`), and
 * what shows the chat, to write one; over the chat, what starts a new
 * conversation, during one, and what shows the list.
 */
export function TasksButtons({ root }: { root: string }) {
  const writing = useWriting(root)
  const projectId = useProjectId(root)
  return writing ? (
    <>
      <NewConversationButton />
      <SideToggle
        to="work"
        projectId={projectId}
        onClick={() => useIssueChat.getState().showIn(null)}
      />
    </>
  ) : (
    <>
      <AutoStartMenu />
      <SideToggle
        to="chat"
        projectId={projectId}
        onClick={() => useIssueChat.getState().showIn(root)}
      />
    </>
  )
}

/**
 * The Tasks page of a project, by its root: the list of its issues (see
 * `WorkList`), or in its place the chat where needs are said and become
 * issues (see `IssueChat`), which the buttons at the end of its row of tabs
 * switch between (see `TasksButtons`). A click on an issue's row of the list
 * opens the issue's panel over the main area (see `WorkPanel`), Review on its
 * row or in its menu its changes (see `ChangesPanel`), as the sidebar's
 * Review does; one shows at a time. Files dropped on the issue written by
 * hand go into its description; anywhere else, to the message being written,
 * which shows then, and which tints the page while they are dragged there.
 */
export function TasksPage({ root }: { root: string }) {
  const writing = useWriting(root)
  const projectId = useProjectId(root)
  const tinted = useIssueChat((state) => state.dragging === 'agent')
  // Entering a child counts too, and leaving one; the drag left the page once they even out.
  const depth = useRef(0)
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col bg-background text-foreground"
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return
        depth.current += 1
        useIssueChat.getState().setDragging(dropWay(event.target))
      }}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        useIssueChat.getState().setDragging(dropWay(event.target))
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) useIssueChat.getState().setDragging(null)
      }}
      // Before the descriptions on the page, which would take the files they
      // do not show as text. They leave alone a drop whose default is
      // prevented, and it still reaches them, so that their drop cursors go.
      onDropCapture={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        depth.current = 0
        const { setDragging, attach, showIn } = useIssueChat.getState()
        setDragging(null)
        showIn(root)
        // As a press there would, the drop closes the panel open over the page.
        useAppStore.getState().setWorkPanelIssue(null)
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
      {writing ? (
        <IssueChat />
      ) : (
        <WorkList
          projectId={projectId}
          onOpen={openPanel}
          onReview={openReview}
          onWrite={() => useIssueChat.getState().showIn(root)}
        />
      )}
      {tinted && (
        <div
          className="pointer-events-none absolute inset-0 z-40 bg-ring/12 dark:bg-ring/18"
          data-testid="chat-drop-tint"
        />
      )}
      <MediaPreview />
    </div>
  )
}

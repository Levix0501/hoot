import { ChevronDownIcon, Maximize2Icon, PlayIcon, XIcon } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { issueTitle } from '../../../shared/issues'
import { useAgentTitle } from '../../lib/agent-title'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { useWorkQueue } from '../../store/work-queue-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { IssueProperties } from '../issues/issue-properties'
import { TitleField } from '../issues/title-field'
import { dropdownMenuParts } from '../menu-parts'
import { AgentTitleInline } from '../agent-title'
import { AgentIcon } from '../provider-icon'
import { SessionEnded } from '../session-ended'
import { TerminalView } from '../terminal-view'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { queuedAgent } from './chat-parts'
import { COMPACT_ROW, ROW_PAD, WORK_ROW, WORK_SCROLL, zoomIntoSession } from './fly'
import { PANEL_PAD, panelPlace, type Box } from './panel-place'
import { QueueMenu } from './queue-menu'
import { ROW_LAYOUT, RowBadge, TITLE_INDENT, titleWeight, useWorkSections } from './work-list'

/** The attribute an issue's panel has, which what happens on the page around it goes by. */
export const WORK_PANEL = 'data-work-panel'

/** Where `element` is on `page`. */
export function boxIn(element: Element, page: Element): Box {
  const box = element.getBoundingClientRect()
  const room = page.getBoundingClientRect()
  return {
    left: box.left - room.left,
    top: box.top - room.top,
    width: box.width,
    height: box.height,
  }
}

/**
 * Where the issue's row whose button is `button` is on `page`, for the
 * issue's panel to open over it: a compact row's as if it had the room over
 * its title that the others, and the panel, have (see `ROW_LAYOUT`).
 */
export function rowBoxIn(button: HTMLElement, page: Element): Box {
  const row = button.closest(`[${WORK_ROW}]`) ?? button
  const box = boxIn(row, page)
  return row.hasAttribute(COMPACT_ROW) ? { ...box, top: box.top - ROW_PAD } : box
}

/** The issue of the work list with id `issueId`, as the list has it now; `null` once it left. */
export function useWorkItem(issueId: number): WorkItem | null {
  const sections = useWorkSections()
  return useMemo(
    () =>
      [
        ...sections.needsYou,
        ...sections.working,
        ...sections.queued,
        ...sections.todo,
        ...sections.completed,
      ].find((item) => item.issue.id === issueId) ?? null,
    [sections, issueId],
  )
}

/**
 * Whether an issue's panel has a side for its agent: its session, what
 * queues the issue for one or starts it, or what resumes it.
 */
const hasAgentSide = (item: WorkItem): boolean =>
  item.sessionId !== null ||
  item.stage === 'todo' ||
  item.stage === 'queued' ||
  item.savedSessionId !== null

/**
 * The issue, edited as on its page: its badge and its title, laid out as its
 * row does so that they are where the row's were, with what closes the panel
 * at their end, and under the title its properties and its description.
 * Enter in the title goes on to the description.
 */
function IssueSide({
  item,
  contentsRef,
  onClose,
}: {
  item: WorkItem
  /** What its properties and description are in, as high as they are. */
  contentsRef: RefObject<HTMLDivElement | null>
  onClose(): void
}) {
  const t = useMessages()
  const { issue } = item
  const updateIssue = useAppStore((state) => state.updateIssue)
  const [statusOpen, setStatusOpen] = useState(false)
  const [priorityOpen, setPriorityOpen] = useState(false)
  // What is typed while the title has the focus; `null` shows the saved title.
  const [typed, setTyped] = useState<string | null>(null)
  const description = useRef<DescriptionEditorHandle>(null)
  // As on its row when the panel opened, and kept, so that the title's
  // letters do not move as the issue's agent starts or stops.
  const [weight] = useState(() => titleWeight(item))
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="work-panel-issue">
      <div
        className={cn(ROW_LAYOUT, 'shrink-0 pb-0')}
        style={{ marginTop: PANEL_PAD, marginInline: PANEL_PAD }}
      >
        <RowBadge item={item} />
        <TitleField
          value={typed ?? issue.title}
          onFocus={() => setTyped(issue.title)}
          onBlur={() => setTyped(null)}
          onChange={(title) => {
            setTyped(title)
            if (issueTitle(title) !== '') updateIssue(issue.id, { title })
          }}
          onEnter={() => description.current?.focus()}
          onEscape={(field) => field.blur()}
          aria-label={t.common.title}
          className={cn('min-w-0 flex-1 py-1.5 text-sm/5 md:text-sm/5', weight)}
          data-user-text=""
          data-testid="work-panel-title"
        />
        <span className="flex h-8 shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={t.common.close}
            data-testid="work-panel-close"
          >
            <XIcon />
          </Button>
        </span>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto pr-4"
        style={{ paddingLeft: PANEL_PAD + TITLE_INDENT }}
      >
        <div ref={contentsRef} className="pb-6">
          <IssueProperties
            issue={issue}
            statusOpen={statusOpen}
            onStatusOpenChange={setStatusOpen}
            priorityOpen={priorityOpen}
            onPriorityOpenChange={setPriorityOpen}
            className="mt-2 -ml-2"
          />
          <DescriptionEditor
            ref={description}
            markdown={issue.description}
            onChange={(markdown) => updateIssue(issue.id, { description: markdown })}
            escapeBlurs
            mediaPlaceId={issue.id}
            className="mt-4 [&_.tiptap]:min-h-16"
            testId="work-panel-description"
          />
        </div>
      </div>
    </div>
  )
}

/** What starts the agent of an issue in the queue, there, after the agent it is queued for, which can change. */
function QueuedStart({ item }: { item: WorkItem }) {
  const t = useMessages()
  const sending = useAppStore((state) => state.sendingIssues.includes(item.issue.id))
  const listed = useAppStore((state) =>
    item.queued === null
      ? undefined
      : state.providers?.agents.find((candidate) => candidate.id === item.queued?.agent.id),
  )
  const titleOf = useAgentTitle()
  const { queued } = item
  if (queued === null) return null
  const title = listed === undefined ? null : titleOf(listed)
  return (
    <div className="flex flex-1 items-center justify-center gap-2" data-testid="work-panel-queued">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className="rounded-full px-2.5"
              data-testid="work-panel-queued-agent"
            />
          }
        >
          <AgentIcon
            toolId={queued.agent.harness}
            providerId={queued.agent.providerId}
            className="size-3.5"
          />
          {title === null ? (
            <span data-user-text="">{queued.agent.name}</span>
          ) : (
            <AgentTitleInline {...title} fallback={queued.agent.name} />
          )}
          <ChevronDownIcon data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-52">
          <ChatAgentMenuEntries
            components={dropdownMenuParts}
            testId="work-panel-queued-agent"
            failure={t.tasks.couldNotQueue}
            onSelect={(agentId) => {
              const agent = queuedAgent(agentId)
              if (agent !== null) useWorkQueue.getState().setAgent(item.issue.id, agent)
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size="sm"
        disabled={sending}
        onClick={() =>
          void useAppStore
            .getState()
            .sendIssueToAgent(item.issue.id, queued.agent.id, { show: false })
        }
        data-testid="work-panel-start"
      >
        {sending ? <Spinner className="size-3.5" /> : <PlayIcon className="fill-current" />}
        {t.tasks.start}
      </Button>
    </div>
  )
}

/** What resumes the issue's closed session, there, with the agent it had. */
function Resume({ item }: { item: WorkItem }) {
  const t = useMessages()
  const saved = item.savedSessionId
  if (saved === null) return null
  return (
    <div className="flex flex-1 items-center justify-center">
      <Button
        variant="outline"
        size="sm"
        onClick={() => useAppStore.getState().openSavedSession(saved, { show: false })}
        data-testid="work-panel-resume"
      >
        {item.agent !== null && (
          <AgentIcon
            toolId={item.agent.toolId}
            providerId={item.agent.providerId}
            className="size-3.5"
          />
        )}
        {t.sessions.resume}
      </Button>
    </div>
  )
}

/**
 * The issue's agent: its session's terminal, which takes the keyboard, once
 * its agent ended with why under it (see `SessionEnded`), and over it, level
 * with the issue's title, the button that grows it into its session's page;
 * for an issue to do, what adds it to the queue, once it has a project, where
 * its agent works; in the queue, what starts it; with its session closed,
 * what resumes it.
 * Its width is the panel's to set (see `WorkPanel`), and includes the line
 * between the sides: on the issue's, the line would move the title by its
 * own width, which differs between screens.
 */
function AgentSide({
  item,
  sideRef,
}: {
  item: WorkItem
  sideRef: RefObject<HTMLDivElement | null>
}) {
  const t = useMessages()
  const session = useAppStore((state) =>
    item.sessionId === null
      ? undefined
      : state.sessions.find((entry) => entry.id === item.sessionId),
  )
  return (
    <div
      ref={sideRef}
      className="flex min-h-0 shrink-0 flex-col border-r"
      data-testid="work-panel-agent"
    >
      <div
        className={cn(ROW_LAYOUT, 'shrink-0 justify-end pb-0')}
        style={{ marginTop: PANEL_PAD, marginRight: PANEL_PAD }}
      >
        <span className="flex h-8 items-center">
          {session !== undefined && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      zoomIntoSession(
                        session.id,
                        sideRef.current?.querySelector<HTMLElement>(
                          '[data-testid=terminal-area]',
                        ) ?? null,
                      )
                    }
                    aria-label={t.tasks.expand}
                    data-testid="work-panel-expand"
                  />
                }
              >
                <Maximize2Icon />
              </TooltipTrigger>
              <TooltipContent side="bottom">{t.tasks.expand}</TooltipContent>
            </Tooltip>
          )}
        </span>
      </div>
      {session !== undefined ? (
        <>
          <TerminalView key={session.id} sessionId={session.id} focused />
          <SessionEnded session={session} inPlace />
        </>
      ) : item.stage === 'todo' ? (
        <div className="flex flex-1 items-center justify-center">
          <QueueMenu
            size="sm"
            align="center"
            disabled={item.issue.projectId === null}
            onPick={(agent) => {
              flushSync(() => useWorkQueue.getState().enqueue(item.issue.id, agent))
              // To the agent picked, which is there instead, and can be changed.
              sideRef.current?.querySelector('button')?.focus()
            }}
            testId="work-panel-queue"
          />
        </div>
      ) : item.stage === 'queued' ? (
        <QueuedStart item={item} />
      ) : (
        <Resume item={item} />
      )}
    </div>
  )
}

/**
 * An issue's panel, opened at once from its row of the work list (`from`,
 * on the Tasks page it is put in), as a select's list opens over its
 * button: the issue's badge and title where the row's are, unless the page has
 * no room for the panel there (see `panelPlace`). The issue shows on its right,
 * edited as on its page; on its left, its agent (see `AgentSide`), whose
 * session the user views there as on its page. The window around it is
 * dimmed, and stays as it was to the pointer: a press anywhere else closes
 * the panel and goes on to what it pressed, but for one on another row,
 * which shows that row's panel instead, and those in menus and pickers,
 * which lie outside the window's root, as the panel's own do. The window has
 * no drag area while it is open, so a press on the top row closes it as
 * well. Esc closes it too, but not from its agent's terminal, where Esc is
 * the agent's, nor from a field, which it leaves first, nor while a menu or
 * a picker is open. It closes as its issue leaves the work list, as its
 * worktree is deleted, or as its row leaves the page.
 */
export function WorkPanel({
  issueId,
  from,
  onClose,
}: {
  issueId: number
  from: Box
  onClose(): void
}) {
  const item = useWorkItem(issueId)
  // Whether it has its agent's side, from when it opens, so that it keeps its shape.
  const [agent] = useState(() => item !== null && hasAgentSide(item))
  const panelRef = useRef<HTMLDivElement>(null)
  const sideRef = useRef<HTMLDivElement>(null)
  const contentsRef = useRef<HTMLDivElement>(null)
  // Where its row was when it was put in place last, and how large the page was.
  const placed = useRef(from)
  const placedIn = useRef({ width: 0, height: 0 })
  const setWorkPanelSession = useAppStore((state) => state.setWorkPanelSession)

  /** Puts the panel where it goes for its row at `row`, as the page it is in is now. */
  const lay = useCallback(
    (row: Box) => {
      const panel = panelRef.current
      const room = panel?.offsetParent
      if (panel === null || room === null || room === undefined) return
      const scroll = room.querySelector(`[${WORK_SCROLL}]`)
      const ceiling = (scroll === null ? 0 : boxIn(scroll, room).top) - PANEL_PAD
      const size = { width: room.clientWidth, height: room.clientHeight }
      placed.current = row
      placedIn.current = size
      const place = panelPlace(row, size, ceiling, agent, (width, most) => {
        panel.style.width = `${width}px`
        panel.style.height = 'auto'
        panel.style.maxHeight = `${most}px`
        return panel.offsetHeight
      })
      panel.style.left = `${place.left}px`
      panel.style.top = `${place.top}px`
      panel.style.width = `${place.width}px`
      panel.style.height = agent ? `${place.room}px` : 'auto'
      panel.style.maxHeight = `${place.room}px`
      if (sideRef.current !== null) sideRef.current.style.width = `${place.agentWidth}px`
    },
    [agent],
  )

  /** Its issue's row, while the page shows it. */
  const shownRow = useCallback(() => {
    const row = panelRef.current?.offsetParent?.querySelector<HTMLElement>(
      `[data-testid=work-row][data-issue-id="${issueId}"]`,
    )
    return row !== null && row !== undefined && row.getClientRects().length > 0 ? row : null
  }, [issueId])

  /** Closes it, the keyboard going back to its row, as a select's goes back to its button. */
  const close = useCallback(() => {
    const row = shownRow()
    onClose()
    row?.focus({ preventScroll: true })
  }, [onClose, shownRow])

  // In place before the window paints.
  useLayoutEffect(() => lay(from), [lay, from])

  // A page that changes size takes the panel along, to where its row is
  // then; only then, so that it stays put as its row moves in the list.
  useEffect(() => {
    const room = panelRef.current?.offsetParent
    if (room === null || room === undefined) return
    const observer = new ResizeObserver(() => {
      const last = placedIn.current
      if (room.clientWidth === last.width && room.clientHeight === last.height) return
      const row = shownRow()
      if (row === null) onClose()
      else lay(rowBoxIn(row, room))
    })
    observer.observe(room)
    return () => observer.disconnect()
  }, [lay, onClose, shownRow])

  // Without its agent's side, it grows with its issue, such as its description
  // once that shows, moving up as far as the page needs it to.
  useEffect(() => {
    const contents = contentsRef.current
    if (agent || contents === null) return
    const observer = new ResizeObserver(() => lay(placed.current))
    observer.observe(contents)
    return () => observer.disconnect()
  }, [agent, lay])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || panelRef.current?.contains(target)) return
      if (target.closest('#root') === null) return
      if (target.closest('[data-testid=work-row]') !== null) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.xterm, input, textarea, [contenteditable=true]')) return
      const open = `[role=menu], [role=listbox], [role=dialog]:not([${WORK_PANEL}])`
      if (document.querySelector(open) !== null) return
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [close])

  // The user may be changing its issue: the queue does not start it by itself meanwhile.
  const setWorkPanelIssue = useAppStore((state) => state.setWorkPanelIssue)
  useEffect(() => {
    setWorkPanelIssue(issueId)
    return () => setWorkPanelIssue(null)
  }, [issueId, setWorkPanelIssue])

  // The user views its agent's session here as on the session's page.
  const sessionId = item?.sessionId ?? null
  useEffect(() => {
    setWorkPanelSession(sessionId)
  }, [sessionId, setWorkPanelSession])
  useEffect(() => () => setWorkPanelSession(null), [setWorkPanelSession])

  // Without its agent's terminal, the keyboard goes to the panel, from where Tab goes into it.
  const terminal = item?.sessionId !== null && item?.sessionId !== undefined
  useEffect(() => {
    if (!terminal) panelRef.current?.focus({ preventScroll: true })
  }, [terminal])

  const gone = item === null || item.worktree?.deleting === true
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-40 bg-black/15 dark:bg-black/40"
        data-testid="work-panel-dim"
      />
      {/*
        The top row is the window's drag area, where a press goes to the
        system and never reaches the page. This takes it away while the panel
        is open. It comes last in the document, after every drag area, since a
        later one, such as the navigation's, would win over it.
      */}
      {createPortal(
        <div className="pointer-events-none fixed inset-0 [app-region:no-drag]" />,
        document.body,
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-label={item?.issue.title}
        tabIndex={-1}
        className="absolute z-50 flex overflow-hidden rounded-xl bg-background shadow-[0_24px_60px_-18px_rgb(0_0_0/0.35),0_8px_20px_-8px_rgb(0_0_0/0.12)] ring-1 ring-foreground/10 outline-none [app-region:no-drag]"
        {...{ [WORK_PANEL]: issueId }}
        data-testid="work-panel"
        data-issue-id={issueId}
      >
        {item !== null && agent && <AgentSide item={item} sideRef={sideRef} />}
        {item !== null && <IssueSide item={item} contentsRef={contentsRef} onClose={close} />}
      </div>
    </>
  )
}

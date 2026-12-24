import { ChevronDownIcon, Maximize2Icon, PlayIcon, SquareTerminalIcon, XIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { isCompleted, issueTitle } from '../../../shared/issues'
import { useAgentTitle } from '../../lib/agent-title'
import { dayOf } from '../../lib/days'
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
import { AreaPanel } from './area-panel'
import { queuedAgent } from './chat-parts'
import { rowOf, zoomIntoSession } from './fly'
import { QueueMenu } from './queue-menu'
import {
  DayHeading,
  LIST_ROOM,
  ROW_LAYOUT,
  RowBadge,
  TITLE_INDENT,
  titleWeight,
  useWorkSections,
} from './work-list'

/** The attribute an issue's panel has, which what happens on the page around it goes by. */
export const WORK_PANEL = 'data-work-panel'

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
 * The issue, edited in place. It starts as the list under it does, so that
 * opening the list's first issue leaves its title where it is: with what its
 * row starts with (see `RowBadge`) and its title, as large and as heavy as
 * there, and over them, once it is completed, the day it was. Level with
 * that, in the panel's corner, is what closes the panel; under the title are
 * the issue's properties and its description. Enter in the title goes on to
 * the description.
 */
function IssueSide({ item, onClose }: { item: WorkItem; onClose(): void }) {
  const t = useMessages()
  const { issue } = item
  const updateIssue = useAppStore((state) => state.updateIssue)
  const [statusOpen, setStatusOpen] = useState(false)
  const [priorityOpen, setPriorityOpen] = useState(false)
  // What is typed while the title has the focus; `null` shows the saved title.
  const [typed, setTyped] = useState<string | null>(null)
  const description = useRef<DescriptionEditorHandle>(null)
  // As in the list when the panel opened, and kept, so that the title stays as
  // it is while the issue's agent starts or stops, or while it is completed.
  const [weight] = useState(() => titleWeight(item))
  const [dated] = useState(() => isCompleted(issue.status))
  return (
    <div
      // Where the page shows the list alone, this is over its agent, and starts
      // at the page's edge, as the list does there, instead of the panel's.
      className="flex min-h-0 min-w-0 flex-1 flex-col border-l @max-[860px]/tasks:order-first @max-[860px]/tasks:-ml-2 @max-[860px]/tasks:border-b @max-[860px]/tasks:border-l-0"
      data-testid="work-panel-issue"
    >
      {/*
        From where the list starts, a little under the panel's top. A title of
        many lines scrolls by itself, and leaves the rest its room.
      */}
      <div className={cn('mt-1.5 max-h-1/2 shrink-0 overflow-y-auto pb-1', LIST_ROOM)}>
        {dated && (
          <div className="mt-3 mb-px h-6">
            {issue.completedAt !== null && <DayHeading day={dayOf(issue.completedAt)} />}
          </div>
        )}
        <div className={cn(ROW_LAYOUT, !dated && 'pt-2')}>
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
            className={cn('mr-6 min-w-0 flex-1 py-1.5 text-sm/5 md:text-sm/5', weight)}
            data-user-text=""
            data-testid="work-panel-title"
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-5 right-3"
            onClick={onClose}
            aria-label={t.common.close}
            data-testid="work-panel-close"
          >
            <XIcon />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {/* In line with the title, and no wider than its text reads well at. */}
        <div className="box-content max-w-2xl pr-2 pb-6" style={{ paddingLeft: TITLE_INDENT }}>
          <IssueProperties
            issue={issue}
            statusOpen={statusOpen}
            onStatusOpenChange={setStatusOpen}
            priorityOpen={priorityOpen}
            onPriorityOpenChange={setPriorityOpen}
            className="mt-1 -ml-2"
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
function Resume({ item, saved }: { item: WorkItem; saved: string }) {
  const t = useMessages()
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
 * with what closes the panel, the button that grows it into its session's
 * page; for an issue to do, what adds it to the queue, once it has a project,
 * where its agent works; in the queue, what starts it; with its session
 * closed, what resumes it; and with no agent, as once it is completed, an
 * icon alone.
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
      className="flex min-h-0 w-1/2 shrink-0 flex-col @max-[860px]/tasks:h-1/2 @max-[860px]/tasks:w-full"
      data-testid="work-panel-agent"
    >
      <div className="flex h-12.5 shrink-0 justify-end pt-5 pr-3">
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
                      sideRef.current?.querySelector<HTMLElement>('[data-testid=terminal-area]') ??
                        null,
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
      ) : item.savedSessionId !== null ? (
        <Resume item={item} saved={item.savedSessionId} />
      ) : (
        <SquareTerminalIcon className="m-auto size-5 text-muted-foreground/40" />
      )}
    </div>
  )
}

/**
 * An issue's panel, opened at once from its row of the work list, over the
 * Tasks page (see `AreaPanel`): on its right, where the list is, the issue
 * (see `IssueSide`), and on its left its agent (see `AgentSide`), whose
 * session the user views there as on its page. Where the page shows the list
 * alone, the issue is over its agent instead. A press anywhere else closes
 * the panel and goes on to what it pressed, but for those in menus and
 * pickers, which lie outside the window's root, as the panel's own do. Esc
 * closes it too, but not from its agent's terminal, where Esc is the agent's,
 * nor from a field, which it leaves first, nor while a menu or a picker is
 * open. It closes as its issue leaves the work list, or as its worktree is
 * deleted.
 */
export function WorkPanel({ issueId, onClose }: { issueId: number; onClose(): void }) {
  const item = useWorkItem(issueId)
  const panelRef = useRef<HTMLDivElement>(null)
  const sideRef = useRef<HTMLDivElement>(null)

  /** Closes it, the keyboard going back to its issue's row. */
  const close = useCallback(() => {
    const row = rowOf(issueId)
    onClose()
    row?.querySelector('button')?.focus({ preventScroll: true })
  }, [issueId, onClose])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || panelRef.current?.contains(target)) return
      if (target.closest('#root') === null) return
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
  const setWorkPanelSession = useAppStore((state) => state.setWorkPanelSession)
  const sessionId = item?.sessionId ?? null
  useEffect(() => {
    setWorkPanelSession(sessionId)
  }, [sessionId, setWorkPanelSession])
  useEffect(() => () => setWorkPanelSession(null), [setWorkPanelSession])

  // Without its agent's terminal, the keyboard goes to the panel, from where Tab goes into it.
  const terminal = sessionId !== null
  useEffect(() => {
    if (!terminal) panelRef.current?.focus({ preventScroll: true })
  }, [terminal])

  const gone = item === null || item.worktree?.deleting === true
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  return (
    <AreaPanel
      ref={panelRef}
      className="@max-[860px]/tasks:flex-col"
      aria-label={item?.issue.title}
      {...{ [WORK_PANEL]: issueId }}
      testId="work-panel"
      data-issue-id={issueId}
    >
      {item !== null && (
        <>
          <AgentSide item={item} sideRef={sideRef} />
          <IssueSide item={item} onClose={close} />
        </>
      )}
    </AreaPanel>
  )
}

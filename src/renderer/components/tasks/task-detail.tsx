import { ChevronDownIcon, Maximize2Icon, PlayIcon } from 'lucide-react'
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { issueTitle } from '../../../shared/issues'
import { getTool } from '../../../shared/tools'
import { queuedAgent } from '../../lib/agent-choices'
import { useAgentTitle } from '../../lib/agent-title'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { isBeingDeleted, isInPane, useAppStore } from '../../store/app-store'
import { noteWrittenIn } from '../../store/tasks-view-store'
import type { WorkAgent, WorkItem } from '../../store/work-items'
import { useWorkQueue } from '../../store/work-queue-store'
import { AgentTitleInline } from '../agent-title'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { IssueProperties } from '../issues/issue-properties'
import { TitleField } from '../issues/title-field'
import { dropdownMenuParts } from '../menu-parts'
import { AgentIcon } from '../provider-icon'
import { SessionEnded } from '../session-ended'
import { TerminalView } from '../terminal-view'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { DoneButton } from './done-button'
import { zoomIntoSession } from './fly'
import { MergeMenu } from './merge-menu'
import { queueIssue, QueueMenu } from './queue-menu'
import { COUNT_COLORS, ReviewCounts, useReadyWork } from './work-changes'

/** An agent by its icon and its title (see `useAgentTitle`), or, once it is not set up any more, its `name`. */
function AgentName({ agent, id, name }: { agent: WorkAgent; id: string | null; name: string }) {
  const listed = useAppStore((state) => state.providers?.agents.find((each) => each.id === id))
  const titleOf = useAgentTitle()
  return (
    <>
      <AgentIcon toolId={agent.toolId} providerId={agent.providerId} className="size-3.5" />
      {listed === undefined ? (
        <span className="truncate" data-user-text="">
          {name}
        </span>
      ) : (
        <AgentTitleInline {...titleOf(listed)} fallback={name} />
      )}
    </>
  )
}

/** For an issue in the queue: the agent it is queued for, which can change, and what starts it. */
function QueuedActions({ item }: { item: WorkItem }) {
  const t = useMessages()
  const sending = useAppStore((state) => state.sendingIssues.includes(item.issue.id))
  const { agent, issue, queued } = item
  if (queued === null || agent === null) return null
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              // Its icon is in line with the title where the row wraps.
              className="-ml-2 min-w-0 px-2"
              data-testid="task-queued-agent"
            />
          }
        >
          <AgentName agent={agent} id={queued.agent.id} name={queued.agent.name} />
          <ChevronDownIcon data-icon="inline-end" className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-52">
          <ChatAgentMenuEntries
            components={dropdownMenuParts}
            testId="task-queued-agent"
            failure={t.tasks.couldNotQueue}
            onSelect={(agentId) => {
              const picked = queuedAgent(agentId)
              if (picked !== null) useWorkQueue.getState().setAgent(issue.id, picked)
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size="sm"
        disabled={sending}
        onClick={() =>
          void useAppStore.getState().sendIssueToAgent(issue.id, queued.agent.id, { show: false })
        }
        data-testid="task-start"
      >
        {sending ? <Spinner className="size-3.5" /> : <PlayIcon className="fill-current" />}
        {t.tasks.start}
      </Button>
    </>
  )
}

/**
 * What can be done with an issue now, by where it is: add it to the queue,
 * once it has a project, where its agent works; there, start it; once its
 * agent stopped with changes to take over (see `useReadyWork`), review them
 * in their tab, and merge them; and once they are merged, be done with it
 * (see `DoneButton`).
 */
function Actions({ item }: { item: WorkItem }): ReactNode {
  const t = useMessages()
  const box = useRef<HTMLDivElement>(null)
  const showChanges = useAppStore((state) => state.showChanges)
  const { issue, projectRoot, stage, state, worktree } = item
  const ready = useReadyWork(projectRoot, worktree?.path ?? null, state)
  return (
    <div ref={box} className="flex min-w-0 items-center gap-2" data-testid="task-actions">
      {stage === 'todo' ? (
        <QueueMenu
          size="sm"
          align="end"
          disabled={issue.projectId === null}
          onPick={(agent) =>
            // To the agent picked, which is there instead, and can be changed.
            queueIssue(issue.id, agent, () => box.current?.querySelector('button'))
          }
          testId="task-queue"
        />
      ) : stage === 'queued' ? (
        <QueuedActions item={item} />
      ) : worktree === null || ready === null ? null : ready === 'merged' ? (
        <DoneButton
          projectRoot={projectRoot}
          worktreePath={worktree.path}
          trigger={<Button size="sm" data-testid="task-done" />}
        />
      ) : (
        <>
          <Button
            variant="outline"
            size="sm"
            className={COUNT_COLORS}
            onClick={() => showChanges(projectRoot, worktree.path)}
            data-testid="task-review"
          >
            {t.worktrees.review}
            <ReviewCounts files={ready} />
          </Button>
          <MergeMenu
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            align="end"
            testId="task-merge-agent"
            trigger={<Button size="sm" data-testid="task-merge" />}
            chevron={<ChevronDownIcon data-icon="inline-end" />}
          />
        </>
      )}
    </div>
  )
}

/**
 * An issue's agent, in a frame: over it, which one it is, and what grows it
 * into its session's page; its session's terminal, which takes the keyboard
 * while `focused`, and once its agent ended, why (see `SessionEnded`); with
 * its session closed, what resumes it, with the agent it had.
 */
function TaskAgent({ item, focused }: { item: WorkItem; focused: boolean }) {
  const t = useMessages()
  const frame = useRef<HTMLDivElement>(null)
  const session = useAppStore((state) =>
    item.sessionId === null
      ? undefined
      : state.sessions.find((entry) => entry.id === item.sessionId),
  )
  const savedId = session?.savedSessionId ?? item.savedSessionId
  const agentId = useAppStore(
    (state) => state.savedSessions.find((entry) => entry.id === savedId)?.agentId ?? null,
  )
  const { agent, savedSessionId } = item
  if (agent === null) return null
  const name = <AgentName agent={agent} id={agentId} name={getTool(agent.toolId).label} />
  return (
    <div
      ref={frame}
      className="mx-6 mb-6 flex min-h-0 shrink-0 grow basis-[55%] flex-col overflow-hidden rounded-xl border @max-[40rem]/task:mx-3 @max-[40rem]/task:mb-3"
      data-testid="task-agent"
    >
      {session !== undefined ? (
        <>
          <div className="flex h-9 shrink-0 items-center gap-2 pr-1.5 pl-3.5 text-[13px]">
            {name}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="ml-auto text-muted-foreground"
                    onClick={() =>
                      zoomIntoSession(
                        session.id,
                        frame.current?.querySelector<HTMLElement>('[data-testid=terminal-area]') ??
                          null,
                      )
                    }
                    aria-label={t.tasks.expand}
                    data-testid="task-expand"
                  />
                }
              >
                <Maximize2Icon />
              </TooltipTrigger>
              <TooltipContent side="bottom">{t.tasks.expand}</TooltipContent>
            </Tooltip>
          </div>
          <TerminalView key={session.id} sessionId={session.id} focused={focused} />
          <SessionEnded session={session} inPlace />
        </>
      ) : (
        savedSessionId !== null && (
          <Button
            variant="outline"
            size="sm"
            className="m-auto"
            onClick={() => useAppStore.getState().openSavedSession(savedSessionId, { show: false })}
            data-testid="task-resume"
          >
            <AgentIcon toolId={agent.toolId} providerId={agent.providerId} className="size-3.5" />
            {t.sessions.resume}
          </Button>
        )
      )}
    </div>
  )
}

/**
 * An issue beside the list of the work, edited in place: its title; what it
 * goes by, with what can be done with it now at the other end (see
 * `Actions`); and past a line its description, which scrolls by itself, the
 * rest staying in view. Once its agent started, the agent has more than half
 * of the height under that (see `TaskAgent`), and the user views its session
 * there as on the session's page; but while another pane shows the session in
 * its own tab, it is there alone, as its terminal is in one place at a time.
 * While its worktree is being deleted, neither its agent nor what can be done
 * with it shows.
 */
export function TaskDetail({ item, focused }: { item: WorkItem; focused: boolean }) {
  const t = useMessages()
  const { issue } = item
  const updateIssue = useAppStore((state) => state.updateIssue)
  const deleting = useAppStore((state) => isBeingDeleted(state, item.worktree?.path ?? null))
  const [statusOpen, setStatusOpen] = useState(false)
  const [priorityOpen, setPriorityOpen] = useState(false)
  // What is typed while the title has the focus; `null` shows the saved title.
  const [typed, setTyped] = useState<string | null>(null)
  const description = useRef<DescriptionEditorHandle>(null)
  const inPane = useAppStore((state) => isInPane(state, item.sessionId))
  const started = item.sessionId !== null || item.savedSessionId !== null
  const agentShown = started && !inPane && !deleting

  const setTaskSession = useAppStore((state) => state.setTaskSession)
  const sessionId = deleting ? null : item.sessionId
  useEffect(() => {
    setTaskSession(sessionId)
    return () => setTaskSession(null)
  }, [sessionId, setTaskSession])

  // Written in while the keyboard is in its title or its description, also
  // while the window is in the background, as to copy something to add.
  const writing = {
    onFocus: () => noteWrittenIn(issue.id),
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(document.activeElement)) noteWrittenIn(null)
    },
  }
  useEffect(() => () => noteWrittenIn(null), [])

  return (
    <article
      className="@container/task flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label={issue.title}
      data-testid="task-detail"
      data-issue-id={issue.id}
    >
      <div className="shrink-0 px-10 pt-7 @max-[40rem]/task:px-6 @max-[40rem]/task:pt-5">
        {/* A title of many lines scrolls by itself, and leaves the rest its room. */}
        <div className="max-h-32 overflow-y-auto" {...writing}>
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
            className="text-[22px]/8 font-semibold tracking-tight md:text-[22px]/8"
            data-user-text=""
            data-testid="task-title"
          />
        </div>
        <div className="mt-2 flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b pb-3.5">
          <IssueProperties
            issue={issue}
            statusOpen={statusOpen}
            onStatusOpenChange={setStatusOpen}
            priorityOpen={priorityOpen}
            onPriorityOpenChange={setPriorityOpen}
            className="-ml-2.5 gap-0.5"
          />
          {!deleting && <Actions item={item} />}
        </div>
      </div>
      <div
        className={cn(
          'min-h-0 overflow-y-auto px-10 @max-[40rem]/task:px-6',
          agentShown ? 'pt-4 pb-5' : 'flex-1 cursor-text pt-6 pb-12',
        )}
        // A press under what is written writes at its end.
        onMouseDown={(event) => {
          if (event.target !== event.currentTarget) return
          event.preventDefault()
          description.current?.focus('end')
        }}
        {...writing}
      >
        <DescriptionEditor
          ref={description}
          markdown={issue.description}
          onChange={(markdown) => updateIssue(issue.id, { description: markdown })}
          escapeBlurs
          large={!agentShown}
          mediaPlaceId={issue.id}
          className="max-w-184"
          testId="task-description"
        />
      </div>
      {agentShown && <TaskAgent item={item} focused={focused} />}
    </article>
  )
}

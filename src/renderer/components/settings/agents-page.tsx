import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DraggableAttributes,
  type DragEndEvent,
  type Modifier,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowDownToLineIcon,
  ArrowRight01Icon,
  Copy01Icon,
  DragDropVerticalIcon,
  ReloadIcon,
  SquareLock01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  belowMinimumVersion,
  installNeedsNodeVersionMessage,
  nodeRequirementMessage,
  type AgentOperationKind,
  type AgentState,
  type InstallTarget,
} from '../../../shared/agents'
import { currentLanguage, messages } from '../../../shared/i18n/messages'
import { isRemotePath } from '../../../shared/remote'
import {
  CODING_TOOLS,
  getCodingTool,
  normalizeHarnessOrder,
  orderedCodingTools,
  reorderHarnesses,
  type CodingToolDefinition,
  type CodingToolId,
} from '../../../shared/tools'
import { api } from '../../lib/api'
import { agentRowStatus, updateAllIncludes, type AgentRowStatus } from '../../lib/agent-status'
import { useCopied } from '../../lib/copied'
import { dragAccessibility } from '../../lib/drag-accessibility'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import {
  DefaultAgentPicker,
  DormantAgentItem,
  DraggedHarnessAgents,
  HarnessAgents,
} from './agent-items'
import { Spinner } from '../ui/spinner'
import { Switch } from '../ui/switch'
import { VersionMenu, type UninstallAsk } from './version-menu'

/** An agent before Hoot has looked for it. */
function unknownAgent(id: CodingToolDefinition['id']): AgentState {
  return {
    id,
    checking: true,
    detected: false,
    installation: null,
    latest: null,
    latestFailed: false,
    stable: null,
    releases: null,
    follow: { kind: 'latest' },
    installRoute: 'official',
    copies: [],
    nodeRequirement: null,
    operation: null,
    launchOptions: null,
    readingLaunchOptions: false,
  }
}

/** Parts of a line, with a middle dot between each two. */
function joined(parts: ReactNode[]): ReactNode[] {
  return parts.flatMap((part, index) => (index === 0 ? [part] : [' · ', part]))
}

/** A chevron that points down while what it opens is open. */
function Chevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <Icon
      icon={ArrowRight01Icon}
      className={cn(
        'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
        open && 'rotate-90',
        className,
      )}
    />
  )
}

/** The text on a row's right, where there is no button. */
function StatusText({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground" data-testid={testId}>
      {children}
    </span>
  )
}

/** A failure of an operation, or a version that could not be read, which a dialog tells in full. */
type AgentFailure =
  | { kind: 'operation'; agent: AgentState }
  | { kind: 'version'; agent: AgentState }

/** A reason that starts with a command, such as npm or an agent's own: its name is always in lowercase. */
const STARTS_WITH_COMMAND = new RegExp(
  `^(?:${['npm', 'brew', ...CODING_TOOLS.map((tool) => tool.command)].join('|')})(?![A-Za-z0-9])`,
)

/** A reason as a sentence of its own. */
function asSentence(reason: string): string {
  const text = STARTS_WITH_COMMAND.test(reason)
    ? reason
    : reason.charAt(0).toLocaleUpperCase(currentLanguage()) + reason.slice(1)
  return /[.!?。！？]$/.test(text) ? text : `${text}${messages().common.fullStop}`
}

/** What a failed operation's title says it could not do: install Claude Code, or install 2.1.330 of it… */
function failureTitle(
  kind: AgentOperationKind,
  label: string,
  version: string | null,
  other: boolean,
): string {
  const t = messages()
  const withVersion = version === null ? label : `${label} ${version}`
  switch (kind) {
    case 'install':
      return t.settings.agents.couldNotInstall(label)
    case 'update':
      return t.settings.agents.couldNotUpdate(label)
    case 'switch':
      return t.settings.agents.couldNotInstall(withVersion)
    case 'uninstall':
      return t.settings.agents.couldNotUninstall(other ? withVersion : label)
  }
}

/**
 * The details of a failed operation, or of a version that could not be
 * read. Where the official installer failed, npm can install the agent
 * instead, when the computer has an npm the user can install with.
 */
function FailureDialog({
  failure,
  npmUsable,
  onClose,
}: {
  failure: AgentFailure
  /** Whether Install can use the computer's npm. */
  npmUsable: boolean
  onClose: () => void
}) {
  const t = useMessages()
  const installAgent = useAppStore((state) => state.installAgent)
  const retry = useAppStore((state) => state.retryAgentOperation)
  const [copied, markCopied] = useCopied()
  const { agent } = failure
  const tool = CODING_TOOLS.find((candidate) => candidate.id === agent.id)
  const label = tool?.label ?? agent.id
  const operation = agent.operation
  const failed = failure.kind === 'operation' && operation?.status === 'failed' ? operation : null
  const installation = agent.installation
  /** What failed, then what to do about it. */
  const withLookUp = (text: string) => [text, t.settings.agents.lookUp].join(t.common.sentenceGap)

  let title: string
  let description: string
  let command: string | null
  let output: string
  let details: string[]
  if (failed === null) {
    title = t.settings.agents.agentDoesNotRun(label)
    description = withLookUp(t.settings.agents.noVersion)
    command = installation?.versionCommand ?? null
    output = installation?.versionOutput ?? ''
    details = []
  } else {
    title = failureTitle(
      failed.kind,
      label,
      failed.version,
      failed.path !== null && failed.path !== installation?.path,
    )
    const { exitCode, seconds } = failed
    const exited = exitCode !== null && exitCode !== 0
    description = withLookUp(
      exited ? t.settings.agents.exited(exitCode, seconds) : asSentence(failed.reason),
    )
    command = failed.command
    output = failed.output
    details = [
      exited ? t.settings.agents.exitedShort(exitCode, seconds) : asSentence(failed.reason),
    ]
  }
  const copyText = [
    ...(command === null ? [] : [`$ ${command}`]),
    ...details,
    ...(output === '' ? [] : ['', output]),
  ].join('\n')

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl" data-testid="agent-failure-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-2">
          {command !== null && (
            <code
              className="block rounded-md bg-muted px-2.5 py-2 font-mono text-xs break-all"
              data-testid="agent-failure-command"
            >
              $ {command}
            </code>
          )}
          {output !== '' && (
            <pre
              className="max-h-64 overflow-y-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs break-all whitespace-pre-wrap text-foreground select-text"
              data-testid="agent-failure-output"
            >
              {output}
            </pre>
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              api.writeClipboardText(copyText)
              markCopied()
            }}
            data-testid="agent-failure-copy"
          >
            <Icon icon={copied ? Tick02Icon : Copy01Icon} />
            {copied ? t.settings.agents.copied : t.settings.agents.copyDetails}
          </Button>
          {failed?.kind === 'install' &&
            failed.route === 'official' &&
            npmUsable &&
            tool?.npmPackage != null &&
            agent.nodeRequirement === null && (
              <Button
                variant="outline"
                onClick={() => {
                  installAgent(agent.id, 'npm')
                  onClose()
                }}
                data-testid="agent-failure-npm"
              >
                {t.settings.agents.installWithNpm}
              </Button>
            )}
          {failed !== null && (
            <Button
              onClick={() => {
                retry(agent.id)
                onClose()
              }}
              data-testid="agent-failure-retry"
            >
              <Icon icon={ReloadIcon} />
              {t.settings.agents.tryAgain}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A red button that opens the details of what went wrong. */
function FailureButton({
  children,
  onClick,
  testId,
}: {
  children: ReactNode
  onClick: () => void
  testId: string
}) {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="shrink-0 text-destructive hover:text-destructive"
      onClick={onClick}
      data-testid={testId}
    >
      <Icon icon={AlertCircleIcon} />
      {children}
      <Icon icon={ArrowRight01Icon} className="-ml-0.5 opacity-60" />
    </Button>
  )
}

/** What a row says while its operation runs: Installing…, Switching to 2.1.330… */
function runningText(status: Extract<AgentRowStatus, { kind: 'running' }>): string {
  const t = messages()
  switch (status.operation) {
    case 'install':
      return t.settings.agents.installing
    case 'update':
      return status.version === null
        ? t.settings.agents.updating
        : t.settings.agents.updatingTo(status.version)
    case 'switch':
      return status.version === null
        ? t.settings.agents.switching
        : t.settings.agents.switchingTo(status.version)
    case 'uninstall':
      return status.other && status.version !== null
        ? t.settings.agents.uninstallingVersion(status.version)
        : t.settings.agents.uninstalling
  }
}

/**
 * What an agent's installation is doing, or what can be done with it: Cancel
 * while it waits its turn, a spinner while it runs, a red link to the details
 * once it has failed, Install or Update, Back to the version it stays on
 * where another has taken its place, or why there is none of these; nothing
 * when it is up to date, or stays on its version.
 */
function AgentActions({
  agent,
  status,
  onFailure,
}: {
  agent: AgentState
  status: AgentRowStatus
  onFailure: (failure: AgentFailure) => void
}) {
  const t = useMessages()
  const installAgent = useAppStore((state) => state.installAgent)
  const updateAgent = useAppStore((state) => state.updateAgent)
  const restoreAgent = useAppStore((state) => state.restoreAgent)
  const cancel = useAppStore((state) => state.cancelAgentOperation)
  const id = agent.id
  const failed = agent.operation?.status === 'failed' ? agent.operation : null
  if (failed !== null) {
    return (
      <FailureButton
        onClick={() => onFailure({ kind: 'operation', agent })}
        testId={`agent-failure-${id}`}
      >
        {t.settings.agents.failed[failed.kind]}
      </FailureButton>
    )
  }
  switch (status.kind) {
    case 'waiting':
      return (
        <span className="flex shrink-0 items-center gap-2">
          <span
            className="text-xs whitespace-nowrap text-muted-foreground"
            data-testid={`agent-status-${id}`}
          >
            {t.settings.agents.waiting}
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => cancel(id)}
            data-testid={`agent-cancel-${id}`}
          >
            {t.common.cancel}
          </Button>
        </span>
      )
    case 'running':
      return (
        <span className="flex shrink-0 items-center gap-2">
          <Spinner className="size-3.5 text-muted-foreground" />
          <span
            className="text-xs whitespace-nowrap text-muted-foreground"
            data-testid={`agent-status-${id}`}
          >
            {runningText(status)}
          </span>
        </span>
      )
    case 'checking':
      return <StatusText testId={`agent-status-${id}`}>{t.common.checking}</StatusText>
    case 'does-not-run':
      return (
        <FailureButton
          onClick={() => onFailure({ kind: 'version', agent })}
          testId={`agent-does-not-run-${id}`}
        >
          {t.settings.agents.doesNotRun}
        </FailureButton>
      )
    case 'install':
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => installAgent(id)}
          data-testid={`agent-install-${id}`}
        >
          {t.settings.agents.install}
        </Button>
      )
    case 'needs-node':
      return <StatusText testId={`agent-status-${id}`}>{t.agents.needsNode}</StatusText>
    case 'needs-write-access':
      return <StatusText testId={`agent-status-${id}`}>{t.agents.needsNpmAccess}</StatusText>
    case 'needs-newer-node':
      return (
        <StatusText testId={`agent-status-${id}`}>
          {installNeedsNodeVersionMessage(status.requirement)}
        </StatusText>
      )
    case 'restore':
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => restoreAgent(id)}
          data-testid={`agent-restore-${id}`}
        >
          {t.settings.agents.backTo(status.version)}
        </Button>
      )
    case 'cannot-check':
      return (
        <StatusText testId={`agent-status-${id}`}>{t.settings.agents.couldNotCheck}</StatusText>
      )
    case 'staying':
    case 'up-to-date':
      return null
    case 'update-elsewhere':
      return (
        <StatusText testId={`agent-status-${id}`}>{t.settings.agents.updateElsewhere}</StatusText>
      )
    case 'update':
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => updateAgent(id)}
          data-testid={`agent-update-${id}`}
        >
          {t.settings.agents.updateTo(status.version)}
        </Button>
      )
    case 'update-blocked':
      return (
        <StatusText testId={`agent-status-${id}`}>
          {t.settings.agents.isOut(status.version)}
        </StatusText>
      )
  }
}

/** The name of a harness dragged, or dragged over. */
const harnessName = ({ id }: { id: UniqueIdentifier }) => getCodingTool(id as CodingToolId).label

/** Keeps a dragged harness moving vertically along the list. */
const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 })

/** Drag activator props attached to a harness row's leading handle and header area. */
interface HarnessDragHandle {
  ref: (node: HTMLElement | null) => void
  attributes: DraggableAttributes
  listeners: ReturnType<typeof useSortable>['listeners']
  /** Whether the harness can currently be dragged to reorder. */
  draggable: boolean
}

/** The notes shown below an installed harness's header row when applicable. */
function harnessNotes(
  tool: CodingToolDefinition,
  agent: AgentState,
  status: AgentRowStatus,
): string[] {
  const version = agent.installation?.version ?? null
  return [
    ...(version !== null && belowMinimumVersion(tool.id, version)
      ? [messages().settings.agents.needsVersion(tool.minimumVersion)]
      : []),
    ...(status.kind === 'update-blocked'
      ? [
          ...(status.node ? [nodeRequirementMessage(status.version, status.node)] : []),
          ...(status.writable ? [] : [messages().agents.folderNotWritable]),
        ]
      : []),
  ]
}

/**
 * An installed harness's row: the program alone, what it is doing or can do,
 * and its version, which opens its version menu; below, that Hoot needs a
 * newer version, where it does, and why Update cannot update it, where it
 * cannot. Its agents follow it (see `HarnessAgents`).
 */
function AgentRow({
  tool,
  agent,
  target,
  showHandle,
  drag,
  onFailure,
  onUninstall,
}: {
  tool: CodingToolDefinition
  agent: AgentState
  target: InstallTarget | null
  /** Whether to show a drag handle at the start of the row. */
  showHandle: boolean
  drag: HarnessDragHandle | null
  onFailure: (failure: AgentFailure) => void
  onUninstall: (ask: UninstallAsk) => void
}) {
  const t = useMessages()
  const status = agentRowStatus(agent, target)
  const id = tool.id
  const notes = harnessNotes(tool, agent, status)
  const draggable = drag?.draggable ?? false
  return (
    <div
      className={cn('flex flex-col gap-2.5 py-3 pr-4', showHandle ? 'pl-3' : 'pl-4')}
      data-testid={`agent-row-${id}`}
      data-status={agent.operation?.status === 'failed' ? 'failed' : status.kind}
    >
      {/* As tall as a button, so that rows line up whether they have one or not. */}
      <div className="flex min-h-7 items-center gap-3">
        <div
          ref={draggable ? drag?.ref : undefined}
          {...(draggable ? drag?.attributes : undefined)}
          {...(draggable ? drag?.listeners : undefined)}
          aria-label={draggable ? t.settings.agents.reorder(tool.label) : undefined}
          className={cn(
            'group/drag -my-3 flex min-h-7 min-w-0 flex-1 items-center py-3 outline-none focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50',
            draggable && 'cursor-grab touch-none select-none',
          )}
          data-testid={showHandle ? `agent-drag-${id}` : undefined}
        >
          {showHandle && (
            <Icon
              icon={DragDropVerticalIcon}
              aria-hidden
              className={cn(
                'mr-1 size-4 shrink-0 text-muted-foreground/45 transition-colors',
                draggable && 'group-hover/drag:text-muted-foreground',
              )}
            />
          )}
          <ToolIcon toolId={id} className="mr-3 size-5 shrink-0" />
          <span className="truncate text-sm font-medium" data-testid={`agent-name-${id}`}>
            {tool.label}
          </span>
        </div>
        <AgentActions agent={agent} status={status} onFailure={onFailure} />
        <VersionMenu agent={agent} onUninstall={onUninstall} />
      </div>
      {notes.length > 0 && (
        <p
          className={cn(
            'text-xs text-muted-foreground',
            showHandle ? '@sm/page:pl-13' : '@sm/page:pl-8',
          )}
          data-testid={`agent-note-${id}`}
        >
          {joined(notes)}
        </p>
      )}
    </div>
  )
}

/**
 * One installed harness and its agents, draggable by the harness's header
 * row to change the order of harnesses.
 */
function SortableHarnessGroup({
  tool,
  agent,
  state,
  loading,
  target,
  showHandle,
  draggable,
  onFailure,
  onUninstall,
}: {
  tool: CodingToolDefinition
  agent: AgentState
  state: AgentState | undefined
  /** Whether the agent state has not loaded yet. */
  loading: boolean
  target: InstallTarget | null
  showHandle: boolean
  draggable: boolean
  onFailure: (failure: AgentFailure) => void
  onUninstall: (ask: UninstallAsk) => void
}) {
  const t = useMessages()
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: tool.id,
    disabled: !draggable,
    attributes: { roleDescription: t.common.dragging.role },
  })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('bg-background', isDragging && 'opacity-0')}
      data-testid={`agent-group-${tool.id}`}
    >
      {loading ? (
        <div
          className={cn('flex items-center py-3 pr-4', showHandle ? 'pl-3' : 'pl-4')}
          data-testid={`agent-row-${tool.id}`}
          data-status="checking"
        >
          {showHandle && (
            <Icon
              icon={DragDropVerticalIcon}
              aria-hidden
              className="mr-1 size-4 shrink-0 text-muted-foreground/45"
            />
          )}
          <ToolIcon toolId={tool.id} className="mr-3 size-5 shrink-0" />
          <span className="min-w-0 flex-1 text-sm font-medium">{tool.label}</span>
          <StatusText testId={`agent-status-${tool.id}`}>{t.common.checking}</StatusText>
        </div>
      ) : (
        <AgentRow
          tool={tool}
          agent={agent}
          target={target}
          showHandle={showHandle}
          drag={{ ref: setActivatorNodeRef, attributes, listeners, draggable }}
          onFailure={onFailure}
          onUninstall={onUninstall}
        />
      )}
      <HarnessAgents harness={tool.id} state={state} indented={showHandle} />
    </div>
  )
}

/** The floating copy of a harness and its agents shown while the harness is dragged. */
function DraggedHarness({
  tool,
  agent,
  target,
}: {
  tool: CodingToolDefinition
  agent: AgentState
  target: InstallTarget | null
}) {
  const status = agentRowStatus(agent, target)
  const notes = harnessNotes(tool, agent, status)
  const version = agent.installation?.version ?? null
  const follows = getCodingTool(tool.id).versions
  const uninstallable =
    agent.installation !== null &&
    (agent.installation.removable || agent.copies.some((copy) => copy.removable))
  return (
    <div
      className="@container/page pointer-events-none cursor-grabbing overflow-hidden rounded-xl border bg-background shadow-md ring-1 ring-foreground/5"
      data-testid="agent-group-dragged"
    >
      <div className="flex flex-col gap-2.5 py-3 pr-4 pl-3">
        <div className="flex min-h-7 items-center gap-3">
          <div className="flex min-h-7 min-w-0 flex-1 items-center">
            <Icon
              icon={DragDropVerticalIcon}
              aria-hidden
              className="mr-1 size-4 shrink-0 text-muted-foreground"
            />
            <ToolIcon toolId={tool.id} className="mr-3 size-5 shrink-0" />
            <span className="truncate text-sm font-medium">{tool.label}</span>
          </div>
          {version !== null && (
            <span className="inline-flex h-6 shrink-0 items-center gap-1 px-2 text-xs text-muted-foreground tabular-nums">
              {agent.follow.kind === 'stay' && <Icon icon={SquareLock01Icon} className="size-3" />}
              {version}
              {(follows || uninstallable) && <Icon icon={ArrowDown01Icon} className="size-3" />}
            </span>
          )}
        </div>
        {notes.length > 0 && (
          <p className="text-xs text-muted-foreground @sm/page:pl-13">{joined(notes)}</p>
        )}
      </div>
      <DraggedHarnessAgents harness={tool.id} state={agent} />
    </div>
  )
}

/** What the confirmation of an uninstall says: the sessions it closes, the copy used instead. */
function uninstallText(
  agent: AgentState,
  ask: UninstallAsk,
  openSessions: number,
): { title: string; text: string } {
  const t = messages()
  const label = CODING_TOOLS.find((tool) => tool.id === agent.id)?.label ?? agent.id
  const several = agent.copies.length > 0
  const title = t.settings.agents.uninstallTitle(
    several && ask.version !== null ? `${label} ${ask.version}` : label,
  )
  const parts: string[] = []
  if (ask.inUse) {
    if (openSessions > 0) parts.push(t.settings.agents.sessionsWillClose(openSessions))
    const next = agent.copies[0]
    if (next !== undefined) {
      parts.push(
        next.runs
          ? t.settings.agents.usedInstead(next.version)
          : t.settings.agents.usedInsteadButDoesNotRun(next.version),
      )
    }
  }
  parts.push(t.settings.agents.settingsStay)
  return { title, text: parts.join(t.common.sentenceGap) }
}

/** Asks before a copy of an agent is uninstalled, saying what follows from it. */
function UninstallDialog({
  ask,
  onClose,
}: {
  ask: { id: CodingToolId; copy: UninstallAsk } | null
  onClose: () => void
}) {
  const t = useMessages()
  const agents = useAppStore((state) => state.agents)
  const sessions = useAppStore((state) => state.sessions)
  const uninstall = useAppStore((state) => state.uninstallAgent)
  // Kept while the dialog fades out after the answer.
  const [shown, setShown] = useState({ title: '', text: '' })
  const agent = ask === null ? undefined : agents?.agents.find((entry) => entry.id === ask.id)
  // Those on this computer: the other computers' run their own copies.
  const openSessions =
    ask === null
      ? 0
      : sessions.filter(
          (session) =>
            session.toolId === ask.id &&
            session.status !== 'exited' &&
            !isRemotePath(session.projectRoot),
        ).length
  const current =
    ask === null || agent === undefined ? null : uninstallText(agent, ask.copy, openSessions)
  if (current !== null && (current.title !== shown.title || current.text !== shown.text)) {
    setShown(current)
  }
  return (
    <AlertDialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent data-testid="agent-uninstall-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{shown.title}</AlertDialogTitle>
          <AlertDialogDescription data-testid="agent-uninstall-text">
            {shown.text}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="agent-uninstall-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (ask !== null) uninstall(ask.id, ask.copy.path)
              onClose()
            }}
            data-testid="agent-uninstall-confirm"
          >
            {t.settings.agents.uninstall}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * The harnesses that are not installed, each with its agents, which wait for
 * it, in a group that ends the list and opens to show them.
 */
function NotInstalledGroup({
  tools,
  states,
  target,
  onFailure,
}: {
  tools: CodingToolDefinition[]
  states: Map<string, AgentState>
  target: InstallTarget | null
  onFailure: (failure: AgentFailure) => void
}) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const agents = useAppStore((state) => state.providers?.agents)
  if (tools.length === 0) return null
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        data-testid="not-installed-group"
      >
        <Chevron open={open} />
        {t.settings.agents.notInstalled(tools.length)}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col divide-y border-t" data-testid="not-installed-list">
          {tools.map((tool) => {
            const agent = states.get(tool.id) ?? unknownAgent(tool.id)
            const waiting = (agents ?? []).filter((made) => made.harness === tool.id)
            return (
              <div key={tool.id} data-testid={`agent-group-${tool.id}`}>
                <div
                  className="flex items-center gap-3 px-4 py-3"
                  data-testid={`agent-row-${tool.id}`}
                  data-status={
                    agent.operation?.status === 'failed'
                      ? 'failed'
                      : agentRowStatus(agent, target).kind
                  }
                >
                  <ToolIcon toolId={tool.id} className="size-5 shrink-0" />
                  {/* As tall as a button, so that rows line up whether they have one or not. */}
                  <span
                    className="flex min-h-7 min-w-0 flex-1 items-center text-sm font-medium"
                    data-testid={`agent-name-${tool.id}`}
                  >
                    {tool.label}
                  </span>
                  <AgentActions
                    agent={agent}
                    status={agentRowStatus(agent, target)}
                    onFailure={onFailure}
                  />
                </div>
                {waiting.map((made) => (
                  <DormantAgentItem key={made.id} agent={made} />
                ))}
              </div>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The settings' Agents page: the default agent and the YOLO mode switch, the
 * installed harnesses, each with its agents and the command each new session
 * of theirs runs, Update all and Re-detect, and below a group of the harnesses
 * that are not installed.
 */
export function AgentsPage() {
  const t = useMessages()
  const agents = useAppStore((state) => state.agents)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const enterAgentsPage = useAppStore((state) => state.enterAgentsPage)
  const detectAgents = useAppStore((state) => state.detectAgents)
  const updateAllAgents = useAppStore((state) => state.updateAllAgents)
  const setYoloMode = useAppStore((state) => state.setYoloMode)
  const setHarnessOrder = useAppStore((state) => state.setHarnessOrder)
  const [failure, setFailure] = useState<AgentFailure | null>(null)
  const [uninstall, setUninstall] = useState<{ id: CodingToolId; copy: UninstallAsk } | null>(null)
  const [updatingAll, setUpdatingAll] = useState(false)
  const [dragged, setDragged] = useState<CodingToolId | null>(null)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  // Whether the Update all run seen last has had an operation pending: it ends
  // once none is, so that a later operation of one agent is not taken for it.
  const updateAllRan = useRef(false)
  useEffect(() => {
    enterAgentsPage()
  }, [enterAgentsPage])

  const harnessOrder = normalizeHarnessOrder(launchSettings?.harnessOrder)
  const orderedTools = orderedCodingTools(harnessOrder)
  const states = new Map(agents?.agents.map((agent) => [agent.id, agent]))
  const installed = orderedTools.filter((tool) => {
    const agent = states.get(tool.id)
    return agent === undefined || !agent.detected || agent.installation !== null
  })
  const notInstalled = orderedTools.filter((tool) => {
    const agent = states.get(tool.id)
    return agent !== undefined && agent.detected && agent.installation === null
  })
  const installedIds = installed.map((tool) => tool.id)
  const showHandles = installed.length > 1
  const canReorder = showHandles && agents !== null && launchSettings !== null
  const draggedTool =
    dragged === null ? null : (installed.find((tool) => tool.id === dragged) ?? null)

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null)
    if (over === null || active.id === over.id) return
    const from = installedIds.indexOf(active.id as CodingToolId)
    const to = installedIds.indexOf(over.id as CodingToolId)
    if (from === -1 || to === -1) return
    setHarnessOrder(reorderHarnesses(harnessOrder, arrayMove(installedIds, from, to)))
  }
  const target = agents?.installTarget ?? null
  const updateAllCandidates = (agents?.agents ?? []).filter((agent) =>
    updateAllIncludes(agent, target),
  )
  const pending = (agents?.agents ?? []).some(
    (agent) => agent.operation?.status === 'waiting' || agent.operation?.status === 'running',
  )
  useEffect(() => {
    if (pending) updateAllRan.current = true
    else if (updateAllRan.current) {
      updateAllRan.current = false
      setUpdatingAll(false)
    }
  }, [pending])
  const updating = updatingAll && pending
  const showUpdateAll = updateAllCandidates.length >= 2 || updating
  const detecting = agents?.detecting ?? false
  const yoloMode = launchSettings?.yoloMode ?? true
  const updateAllButton = (
    <Button
      variant="outline"
      size="sm"
      disabled={updating}
      onClick={() => {
        setUpdatingAll(true)
        updateAllAgents()
      }}
      data-testid="agents-update-all"
    >
      {updating ? <Spinner /> : <Icon icon={ArrowDownToLineIcon} />}
      {updating ? t.settings.agents.updatingAll : t.settings.agents.updateAll}
    </Button>
  )

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="agents-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="@container/page mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.agents}</h1>
            <div className="flex items-center gap-2">
              {showUpdateAll && updateAllButton}
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={t.settings.agents.redetect}
                onClick={detectAgents}
                data-testid="agents-redetect"
              >
                {detecting ? <Spinner /> : <Icon icon={ReloadIcon} />}
              </Button>
            </div>
          </div>

          <div className="flex flex-col divide-y rounded-xl border">
            <div className="flex items-center gap-4 px-4 py-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium" id="default-agent-label">
                  {t.settings.agents.defaultAgent}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t.settings.agents.defaultNote}
                </span>
              </span>
              <DefaultAgentPicker />
            </div>
            <label className="flex items-center gap-4 px-4 py-3 not-has-data-disabled:cursor-pointer">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium" id="yolo-mode-label">
                  {t.settings.agents.yolo}
                </span>
                <span className="text-xs text-muted-foreground">{t.settings.agents.yoloNote}</span>
              </span>
              <Switch
                checked={yoloMode}
                onCheckedChange={setYoloMode}
                disabled={launchSettings === null}
                aria-labelledby="yolo-mode-label"
                data-testid="yolo-mode"
              />
            </label>
          </div>

          <div
            className="flex flex-col divide-y overflow-hidden rounded-xl border"
            data-testid="agents-list"
          >
            {installed.length > 0 && (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToVerticalAxis]}
                onDragStart={({ active }) => setDragged(active.id as CodingToolId)}
                onDragEnd={onDragEnd}
                onDragCancel={() => setDragged(null)}
                accessibility={dragAccessibility(t, harnessName)}
              >
                <SortableContext items={installedIds} strategy={verticalListSortingStrategy}>
                  <div className="flex flex-col divide-y">
                    {installed.map((tool) => {
                      const agent = states.get(tool.id) ?? unknownAgent(tool.id)
                      return (
                        <SortableHarnessGroup
                          key={tool.id}
                          tool={tool}
                          agent={agent}
                          state={states.get(tool.id)}
                          loading={agents === null}
                          target={target}
                          showHandle={showHandles}
                          draggable={canReorder}
                          onFailure={setFailure}
                          onUninstall={(copy) => setUninstall({ id: tool.id, copy })}
                        />
                      )
                    })}
                  </div>
                </SortableContext>
                {createPortal(
                  <>
                    {/*
                      While a harness is dragged, the pointer shows a grab
                      wherever it is, and no part of the window drags the window.
                    */}
                    {dragged !== null && (
                      <div className="fixed inset-0 z-[998] cursor-grabbing [app-region:no-drag]" />
                    )}
                    <DragOverlay zIndex={999}>
                      {draggedTool === null ? null : (
                        <DraggedHarness
                          tool={draggedTool}
                          agent={states.get(draggedTool.id) ?? unknownAgent(draggedTool.id)}
                          target={target}
                        />
                      )}
                    </DragOverlay>
                  </>,
                  document.body,
                )}
              </DndContext>
            )}
            <NotInstalledGroup
              tools={notInstalled}
              states={states}
              target={target}
              onFailure={setFailure}
            />
          </div>
        </div>
      </div>
      {failure !== null && (
        <FailureDialog
          failure={failure}
          npmUsable={target?.kind === 'npm'}
          onClose={() => setFailure(null)}
        />
      )}
      <UninstallDialog ask={uninstall} onClose={() => setUninstall(null)} />
    </div>
  )
}

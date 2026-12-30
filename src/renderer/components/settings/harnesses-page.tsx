import {
  AlertCircleIcon,
  ArrowDownToLineIcon,
  ArrowRight01Icon,
  Copy01Icon,
  ReloadIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  belowMinimumVersion,
  installNeedsNodeVersionMessage,
  nodeRequirementMessage,
  type AgentOperationKind,
  type AgentState,
  type InstallTarget,
} from '../../../shared/agents'
import { currentLanguage, messages } from '../../../shared/i18n/messages'
import { canRun, ownProvider } from '../../../shared/providers'
import { isRemotePath } from '../../../shared/remote'
import { CODING_TOOLS, getCodingTool, type CodingToolId } from '../../../shared/tools'
import { api } from '../../lib/api'
import { agentRowStatus, updateAllIncludes, type AgentRowStatus } from '../../lib/agent-status'
import { useCopied } from '../../lib/copied'
import { useHarnesses } from '../../lib/harnesses'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Spinner } from '../ui/spinner'
import { SettingsCard, SettingsColumn, SettingsItem, SettingsSection } from './settings-column'
import { VersionMenu, type UninstallAsk } from './version-menu'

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

/** What keeps an installed harness from being used, or from being updated. */
function harnessNotes(agent: AgentState, status: AgentRowStatus): string[] {
  const version = agent.installation?.version ?? null
  return [
    ...(version !== null && belowMinimumVersion(agent.id, version)
      ? [messages().settings.agents.needsVersion(getCodingTool(agent.id).minimumVersion)]
      : []),
    ...(status.kind === 'update-blocked'
      ? [
          ...(status.node ? [nodeRequirementMessage(status.version, status.node)] : []),
          ...(status.writable ? [] : [messages().agents.folderNotWritable]),
        ]
      : []),
  ]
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
 * Where a harness's models come from: its own account, unless it says it is
 * signed in to none, and those of the user's providers it can run.
 */
function useSourceNames(agent: AgentState): string[] {
  const providers = useAppStore((state) => state.providers?.providers) ?? []
  return [
    ...(agent.launchOptions?.signedOut === true ? [] : [ownProvider(agent.id)]),
    ...providers.filter((provider) => canRun(provider, agent.id)),
  ].map(({ name }) => name)
}

/**
 * A harness: its name, over what keeps it from being used or updated, or else
 * where its models come from; and at the row's end what it is doing or can do,
 * and its version, which opens its version menu.
 */
function HarnessRow({
  agent,
  target,
  onFailure,
  onUninstall,
}: {
  agent: AgentState
  target: InstallTarget | null
  onFailure: (failure: AgentFailure) => void
  onUninstall: (ask: UninstallAsk) => void
}) {
  const t = useMessages()
  const { id } = agent
  const status = agentRowStatus(agent, target)
  const notes = harnessNotes(agent, status)
  const sources = useSourceNames(agent)
  const installed = agent.installation !== null
  return (
    <SettingsItem
      testId={`harness-${id}`}
      // The longest name fits.
      contentClassName="basis-40"
      action={
        <>
          <AgentActions agent={agent} status={status} onFailure={onFailure} />
          <VersionMenu agent={agent} onUninstall={onUninstall} />
        </>
      }
    >
      <ToolIcon toolId={id} className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate">{getCodingTool(id).label}</span>
        {installed && (
          <span
            className={cn(
              'text-xs font-normal text-muted-foreground',
              notes.length === 0 && 'truncate',
            )}
            data-testid={`harness-note-${id}`}
          >
            {notes.length > 0
              ? notes.join(' · ')
              : sources.join(' · ') || t.settings.agent.notSignedIn}
          </span>
        )}
      </span>
    </SettingsItem>
  )
}

/**
 * The settings' Harnesses page: the programs that run the agents, those
 * installed, with Update all and Re-detect, and those to install.
 */
export function HarnessesPage() {
  const t = useMessages()
  const agents = useAppStore((state) => state.agents)
  const enterAgentsPage = useAppStore((state) => state.enterAgentsPage)
  const detectAgents = useAppStore((state) => state.detectAgents)
  const updateAllAgents = useAppStore((state) => state.updateAllAgents)
  const { installed, notInstalled } = useHarnesses()
  const [failure, setFailure] = useState<AgentFailure | null>(null)
  const [uninstall, setUninstall] = useState<{ id: CodingToolId; copy: UninstallAsk } | null>(null)
  const [updatingAll, setUpdatingAll] = useState(false)
  // Whether the Update all run seen last has had an operation pending: it ends
  // once none is, so that a later operation of one agent is not taken for it.
  const updateAllRan = useRef(false)
  useEffect(() => {
    enterAgentsPage()
  }, [enterAgentsPage])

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
  const actions = (
    <span className="flex items-center gap-2">
      {(updateAllCandidates.length >= 2 || updating) && (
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
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label={t.settings.agents.redetect}
        onClick={detectAgents}
        data-testid="agents-redetect"
      >
        {agents?.detecting ? <Spinner /> : <Icon icon={ReloadIcon} />}
      </Button>
    </span>
  )
  const groups = [
    { id: 'installed' as const, harnesses: installed },
    { id: 'notInstalled' as const, harnesses: notInstalled },
  ].filter(({ harnesses }) => harnesses.length > 0)

  return (
    <>
      <SettingsColumn title={t.settings.nav.harnesses} testId="harnesses-page">
        {groups.map(({ id, harnesses }, index) => (
          <SettingsSection
            key={id}
            title={t.settings.harnesses[id]}
            action={index === 0 && actions}
            testId={`harnesses-${id}`}
          >
            <SettingsCard>
              {harnesses.map((agent) => (
                <HarnessRow
                  key={agent.id}
                  agent={agent}
                  target={target}
                  onFailure={setFailure}
                  onUninstall={(copy) => setUninstall({ id: agent.id, copy })}
                />
              ))}
            </SettingsCard>
          </SettingsSection>
        ))}
      </SettingsColumn>
      {failure !== null && (
        <FailureDialog
          failure={failure}
          npmUsable={target?.kind === 'npm'}
          onClose={() => setFailure(null)}
        />
      )}
      <UninstallDialog ask={uninstall} onClose={() => setUninstall(null)} />
    </>
  )
}

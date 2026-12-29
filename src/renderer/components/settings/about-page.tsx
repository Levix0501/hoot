import { ArrowUpRight01Icon, Copy01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { environmentEntries, environmentText, type AppInfo } from '../../../shared/app-info'
import { HOOT_NEW_ISSUE_URL, HOOT_REPOSITORY_URL, releaseNotesUrl } from '../../../shared/links'
import type { SessionHostStatus } from '../../../shared/pty-protocol'
import { firstLine, type UpdateStatus } from '../../../shared/updates'
import hootOwl from '../../assets/hoot-owl.png'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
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
import { Progress } from '../ui/progress'
import { Spinner } from '../ui/spinner'
import { Switch } from '../ui/switch'
import { Group } from './group'
import { openInBrowser, TextLink } from './text-link'

/** A row of Hoot's group that opens a page in the default browser. */
function LinkRow({ href, label, testId }: { href: string; label: string; testId: string }) {
  return (
    <a
      href={href}
      onClick={openInBrowser}
      className="flex items-center justify-between gap-3 px-4 py-3 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      data-testid={testId}
    >
      <span className="min-w-0">{label}</span>
      <Icon icon={ArrowUpRight01Icon} className="size-4 text-muted-foreground" aria-hidden />
    </a>
  )
}

/** Hoot's icon: the owl on white, in the rounded square the app icon has. */
function HootIcon() {
  return (
    <img
      src={hootOwl}
      alt=""
      draggable={false}
      className="size-12 shrink-0 rounded-[22%] bg-white shadow-xs ring-1 ring-foreground/10"
      data-testid="about-icon"
    />
  )
}

/** Hoot's name and version, and where to read what changed, to see its code and to report an issue. */
function HootGroup({ info }: { info: AppInfo }) {
  const t = useMessages()
  return (
    <div
      className="flex flex-col divide-y overflow-hidden rounded-xl border"
      data-testid="about-hoot"
    >
      <div className="flex items-center gap-4 px-4 py-4">
        <HootIcon />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-base leading-6 font-semibold" data-testid="about-name">
            Hoot
          </span>
          <span className="text-sm break-words text-muted-foreground" data-testid="about-version">
            {t.settings.about.version(info.version)}
          </span>
        </div>
      </div>
      <LinkRow
        href={releaseNotesUrl(info.version)}
        label={t.settings.about.releaseNotes}
        testId="about-release-notes"
      />
      <LinkRow href={HOOT_REPOSITORY_URL} label="GitHub" testId="about-github" />
      <LinkRow
        href={HOOT_NEW_ISSUE_URL}
        label={t.settings.about.reportIssue}
        testId="about-report-issue"
      />
    </div>
  )
}

/** The row's text on the left, and on the right what can be done. */
function UpdateRow({
  action,
  testId,
  children,
}: {
  action?: ReactNode
  testId: string
  children: ReactNode
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3" data-testid={testId}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        {children}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

function CheckForUpdatesButton({ disabled = false }: { disabled?: boolean }) {
  const t = useMessages()
  const checkForUpdates = useAppStore((state) => state.checkForUpdates)
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={checkForUpdates}
      disabled={disabled}
      data-testid="about-check-for-updates"
    >
      {t.settings.about.checkForUpdates}
    </Button>
  )
}

/** Why a look for a newer version failed: the first line of the reason, and all of it on request. */
function FailedRow({ message }: { message: string }) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const reason = firstLine(message)
  return (
    <Collapsible open={open} onOpenChange={setOpen} data-testid="about-update-failed">
      <div className="flex items-start gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
          <span>{t.settings.about.couldNotCheck}</span>
          <span
            className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]"
            data-testid="about-update-reason"
          >
            {reason}
            {reason !== '' && ' '}
            <CollapsibleTrigger
              render={
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
                  data-testid="about-update-details"
                />
              }
            >
              {open ? t.settings.about.hideDetails : t.settings.about.showDetails}
            </CollapsibleTrigger>
          </span>
        </div>
        <div className="shrink-0">
          <CheckForUpdatesButton />
        </div>
      </div>
      <CollapsibleContent>
        <pre
          className="mx-4 mb-3 max-h-72 overflow-y-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs break-all whitespace-pre-wrap text-foreground select-text"
          data-testid="about-update-reason-full"
        >
          {message}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Tells what a newer version changes, beside its name. */
function ReleaseNotesLink({ version }: { version: string }) {
  const t = useMessages()
  return (
    <TextLink href={releaseNotesUrl(version)} testId="about-update-release-notes">
      {t.settings.about.releaseNotes}
    </TextLink>
  )
}

/** Hoot is looking for a newer version. */
function CheckingRow() {
  const t = useMessages()
  return (
    <UpdateRow testId="about-update-checking" action={<CheckForUpdatesButton disabled />}>
      <Spinner className="size-4 text-muted-foreground" aria-hidden />
      {t.settings.about.checking}
    </UpdateRow>
  )
}

/** The newer version that is out, or else how the latest look for one went. */
function UpdatesRow({ updates }: { updates: UpdateStatus | null }) {
  const t = useMessages()
  const installUpdate = useAppStore((state) => state.installUpdate)
  // Not read yet: the row stays empty, which is as high as the rows are.
  if (updates === null) return <UpdateRow testId="about-update-unknown">{null}</UpdateRow>
  const { state: update, check, asked } = updates
  if (check.kind === 'unsupported') {
    return <UpdateRow testId="about-update-source">{t.settings.about.builtFromSource}</UpdateRow>
  }

  switch (update.kind) {
    case 'available':
      // Asked for, the newest version is looked for first.
      if (asked) return <CheckingRow />
      return (
        <UpdateRow
          testId="about-update-available"
          action={
            <Button size="sm" onClick={installUpdate} data-testid="about-update">
              {t.settings.about.updateTo(update.version)}
            </Button>
          }
        >
          {t.settings.about.available(update.version)}
          <ReleaseNotesLink version={update.version} />
        </UpdateRow>
      )
    case 'downloading':
      return (
        <div
          className="flex min-h-14 flex-col justify-center gap-2 px-4 py-3"
          data-testid="about-update-downloading"
        >
          <span className="text-sm tabular-nums">
            {t.settings.about.downloading(update.version, update.percent)}
          </span>
          <Progress
            value={update.percent}
            aria-label={t.settings.about.downloadingLabel(update.version)}
            data-testid="about-update-progress"
          />
        </div>
      )
    case 'downloaded':
      if (asked) return <CheckingRow />
      return (
        <UpdateRow
          testId="about-update-downloaded"
          action={
            <Button size="sm" onClick={installUpdate} data-testid="about-restart-to-update">
              {t.updates.restartToUpdate}
            </Button>
          }
        >
          {t.settings.about.downloaded(update.version)}
          <ReleaseNotesLink version={update.version} />
        </UpdateRow>
      )
    case 'restarting':
      return (
        <UpdateRow testId="about-update-restarting">
          <Spinner className="size-4 text-muted-foreground" aria-hidden />
          {t.settings.about.restarting}
        </UpdateRow>
      )
    case 'none':
      break
  }

  // Before the first look, one is on its way: showing the page starts it.
  if (check.kind === 'checking' || check.kind === 'idle') return <CheckingRow />
  if (check.kind === 'failed') return <FailedRow message={check.message} />
  return (
    <UpdateRow testId="about-update-up-to-date" action={<CheckForUpdatesButton />}>
      {t.settings.about.upToDate}
    </UpdateRow>
  )
}

/** Whether newer versions download by themselves; absent from a Hoot that does not update itself. */
function AutomaticUpdatesRow({ updates }: { updates: UpdateStatus | null }) {
  const t = useMessages()
  const setAutomaticUpdates = useAppStore((state) => state.setAutomaticUpdates)
  if (updates === null || updates.check.kind === 'unsupported') return null
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 text-sm">
      <span className="min-w-0 flex-1">{t.settings.about.downloadAutomatically}</span>
      <Switch
        checked={updates.automatic}
        onCheckedChange={setAutomaticUpdates}
        data-testid="about-automatic-updates"
      />
    </label>
  )
}

/** Puts the environment, for a bug report, on the clipboard; the button shows it has. */
function CopyEnvironmentButton({ info }: { info: AppInfo }) {
  const t = useMessages()
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        api.writeClipboardText(environmentText(info))
        setCopied(true)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(false), 1500)
      }}
      data-testid="about-copy"
    >
      <Icon icon={copied ? Tick02Icon : Copy01Icon} />
      {t.settings.about.copy}
    </Button>
  )
}

/** What Hoot runs on: the system, and Electron with the Chromium and Node.js in it. */
function EnvironmentRows({ info }: { info: AppInfo }) {
  return environmentEntries(info).map(({ name, value }) => (
    <div key={name} className="px-4 py-2.5 text-sm [overflow-wrap:anywhere]">
      <span className="inline-block w-24 align-top text-muted-foreground">{name}</span>{' '}
      <span className="tabular-nums">{value}</span>
    </div>
  ))
}

/** Background session host status and manual stop/restart control. */
function SessionHostRow({ host }: { host: SessionHostStatus | null }) {
  const t = useMessages()
  const stopAllSessions = useAppStore((state) => state.stopAllSessions)
  const restartSessionHost = useAppStore((state) => state.restartSessionHost)
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** What the button is doing, until it is done. */
  const [busy, setBusy] = useState<'stopping' | 'restarting' | null>(null)

  if (host === null) return <UpdateRow testId="about-session-host-unknown">{null}</UpdateRow>

  // With sessions running, it stops them and the host; without, it starts
  // the host again, of this Hoot's version.
  const performReset = async () => {
    const stopping = host.runningSessions > 0
    setBusy(stopping ? 'stopping' : 'restarting')
    try {
      if (stopping) await stopAllSessions()
      else await restartSessionHost()
    } finally {
      setBusy(null)
    }
  }

  const handleAction = () => {
    if (host.runningSessions > 0) {
      setConfirmOpen(true)
      return
    }
    void performReset()
  }

  const buttonLabel =
    host.runningSessions > 0 ? t.settings.about.stopAll : t.settings.about.restartHost

  return (
    <>
      <UpdateRow
        testId="about-session-host-row"
        action={
          host.running ? (
            <Button
              variant={host.runningSessions > 0 ? 'destructive' : 'outline'}
              size="sm"
              disabled={busy !== null}
              onClick={handleAction}
              data-testid="about-session-host-action"
            >
              {busy === null ? buttonLabel : t.settings.about[busy]}
            </Button>
          ) : undefined
        }
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span>
            {host.running
              ? t.settings.about.runningInBackground(
                  t.settings.about.activeSessions(host.runningSessions),
                )
              : t.settings.about.notRunning}
          </span>
          <span className="text-xs text-muted-foreground">
            {host.running
              ? host.outdated && host.appVersion !== null
                ? t.settings.about.startedBy(String(host.pid), host.appVersion)
                : t.settings.about.stayAlive(String(host.pid))
              : t.settings.about.stayAliveInBackground}
          </span>
        </div>
      </UpdateRow>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent
          data-testid="session-host-confirm-dialog"
          finalFocus={focusAfterOverlay}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t.settings.about.stopAllTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.settings.about.stopAllNote(host.runningSessions)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmOpen(false)
                void performReset()
              }}
              data-testid="session-host-confirm"
            >
              {host.runningSessions === 1 ? t.settings.about.stopOne : t.settings.about.stopAll}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * The settings' About page: Hoot's name and version with links to what
 * changed in it, to its code and to reporting an issue; whether a newer
 * version is out, which showing the page looks for, restarting into it, and
 * whether newer versions download by themselves; and what Hoot runs on, which
 * Copy puts on the clipboard.
 */
export function AboutPage() {
  const t = useMessages()
  const info = useAppStore((state) => state.appInfo)
  const updates = useAppStore((state) => state.updates)
  const sessionHost = useAppStore((state) => state.sessionHost)
  const checkForUpdates = useAppStore((state) => state.checkForUpdates)
  useEffect(() => {
    checkForUpdates()
  }, [checkForUpdates])

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="about-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.about}</h1>
          {info && (
            <>
              <HootGroup info={info} />
              <Group title={t.settings.about.updates} testId="about-updates">
                <UpdatesRow updates={updates} />
                <AutomaticUpdatesRow updates={updates} />
              </Group>
              <Group title={t.settings.about.sessions} testId="about-session-host">
                <SessionHostRow host={sessionHost} />
              </Group>
              <Group
                title={t.settings.about.environment}
                action={<CopyEnvironmentButton info={info} />}
                testId="about-environment"
              >
                <EnvironmentRows info={info} />
              </Group>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

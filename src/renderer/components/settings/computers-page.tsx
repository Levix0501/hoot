import { Delete02Icon, EllipsisIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { useId, useState, type ReactNode } from 'react'
import { thisComputerName } from '../../../shared/file-manager'
import { messages } from '../../../shared/i18n/messages'
import type { RelayState, RemoteComputer, RemoteState } from '../../../shared/remote'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { focusAfterOverlay } from '../../store/app-store'
import { useRemoteStore } from '../../store/remote-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Input } from '../ui/input'
import { Spinner } from '../ui/spinner'
import { Switch } from '../ui/switch'
import { Group } from './group'

function Row({
  children,
  action,
  testId,
}: {
  children: ReactNode
  action?: ReactNode
  testId?: string
}) {
  return (
    <div className="flex min-h-12 items-center gap-4 px-4 py-2.5" data-testid={testId}>
      <div className="flex min-w-0 flex-1 items-center gap-3 text-sm">{children}</div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

/** A connection as a light: green while it is up, a spinner while it is being made. */
function ConnectionLight({ connection }: { connection: RemoteComputer['connection'] }) {
  const t = useMessages()
  return (
    <span
      className="flex size-3 shrink-0 items-center justify-center text-muted-foreground"
      data-testid="connection-light"
      data-connection={connection}
    >
      {connection === 'connecting' ? (
        <Spinner className="size-3" />
      ) : (
        <span
          className={cn(
            'size-1.5 rounded-full',
            connection === 'connected' ? 'bg-emerald-500' : 'bg-muted-foreground/50',
          )}
        />
      )}
      <span className="sr-only">{t.computers.states[connection]}</span>
    </span>
  )
}

/** The ⋯ of a paired device or an added computer, which removes it. */
function RowMenu({ name, onRemove }: { name: string; onRemove: () => void }) {
  const t = useMessages()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t.common.moreActions(name)}
            className="-mr-1.5 text-muted-foreground"
          />
        }
        data-testid="row-menu"
      >
        <Icon icon={EllipsisIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40" finalFocus={focusAfterOverlay}>
        <DropdownMenuItem variant="destructive" onClick={onRemove} data-testid="row-remove">
          <Icon icon={Delete02Icon} />
          {t.common.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The relay this computer is reached through from other networks. What is
 * typed is kept with Enter, or as the field is left, unless it is no
 * address; Esc puts back what was there.
 */
function RelayRow({ relay }: { relay: RelayState | null }) {
  const t = useMessages()
  const setRelay = useRemoteStore((state) => state.setRelay)
  const inputId = useId()
  const kept = relay?.address ?? ''
  /** What is typed and not kept, if anything. */
  const [typed, setTyped] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const type = (text: string | null) => {
    setTyped(text)
    setInvalid(false)
  }
  const keep = async () => {
    if (typed === null) return
    if (typed.trim() === kept || (await setRelay(typed))) type(null)
    else setInvalid(true)
  }
  return (
    <Row testId="relay">
      <label htmlFor={inputId} className="break-keep">
        {t.computers.relay}
      </label>
      {relay !== null && (
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <ConnectionLight connection={relay.connection} />
          <span aria-hidden>{t.computers.states[relay.connection]}</span>
        </span>
      )}
      <Input
        id={inputId}
        value={typed ?? kept}
        onChange={(event) => type(event.target.value)}
        onBlur={() => void keep()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') void keep()
          if (event.key === 'Escape') type(null)
        }}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        placeholder="relay.example.com"
        className="ml-auto w-56 font-mono text-sm"
        data-testid="relay-address"
      />
    </Row>
  )
}

/**
 * This computer as a host: the button that shows a code to pair a device,
 * whether devices may connect, and the relay they reach it through.
 */
function ThisComputerGroup({ remote }: { remote: RemoteState }) {
  const t = useMessages()
  const setSharing = useRemoteStore((state) => state.setSharing)
  const openPairing = useRemoteStore((state) => state.openPairing)
  const switchId = useId()
  const { sharing } = remote
  return (
    <Group title={thisComputerName(api.platform)} testId="this-computer">
      <Row
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void openPairing()}
            data-testid="show-qr-code"
          >
            {t.computers.showQrCode}
          </Button>
        }
      >
        {t.computers.pairing.title}
      </Row>
      <label
        className="flex min-h-12 cursor-pointer items-center gap-4 px-4 py-2.5"
        htmlFor={switchId}
      >
        <span className="min-w-0 flex-1 text-sm">{t.computers.allow}</span>
        <Switch
          id={switchId}
          checked={sharing.on}
          onCheckedChange={(on) => void setSharing(on)}
          data-testid="sharing-switch"
        />
      </label>
      {sharing.status === 'failed' && (
        <Row testId="sharing-failed">
          <span className="min-w-0 text-destructive">{sharing.error}</span>
        </Row>
      )}
      {sharing.status === 'listening' && <RelayRow relay={sharing.relay} />}
    </Group>
  )
}

/** The title of the computers that paired with this one, on `platform` (a `process.platform` value). */
function pairedTitle(platform: string): string {
  const { pairedWithMac, pairedWithPc, pairedWithComputer } = messages().computers
  if (platform === 'darwin') return pairedWithMac
  return platform === 'win32' ? pairedWithPc : pairedWithComputer
}

/** The devices that paired with this computer, each of which can be removed. */
function PairedGroup({ remote }: { remote: RemoteState }) {
  const removePairedComputer = useRemoteStore((state) => state.removePairedComputer)
  if (remote.paired.length === 0) return null
  return (
    <Group title={pairedTitle(api.platform)} testId="paired">
      {remote.paired.map((paired) => (
        <Row
          key={paired.id}
          testId="paired-computer"
          action={<RowMenu name={paired.name} onRemove={() => removePairedComputer(paired.id)} />}
        >
          <ConnectionLight connection={paired.connected ? 'connected' : 'offline'} />
          <span className="min-w-0 truncate">{paired.name}</span>
        </Row>
      ))}
    </Group>
  )
}

/** A computer this one connects to: its name over its address, or over which Hoot is to be updated. */
function OtherComputer({ computer }: { computer: RemoteComputer }) {
  const t = useMessages()
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  const reconnectComputer = useRemoteStore((state) => state.reconnectComputer)
  const removeComputer = useRemoteStore((state) => state.removeComputer)
  const { connection } = computer
  const outdated = connection === 'update-here' || connection === 'update-there'
  return (
    <Row
      testId="other-computer"
      action={
        <>
          {connection === 'unpaired' && (
            <Button variant="outline" size="sm" onClick={() => openAddComputer(computer)}>
              {t.computers.pairAgainMenu}
            </Button>
          )}
          {(connection === 'offline' || connection === 'update-there') && (
            <Button variant="outline" size="sm" onClick={() => reconnectComputer(computer.id)}>
              {t.computers.reconnect}
            </Button>
          )}
          <RowMenu name={computer.name} onRemove={() => removeComputer(computer.id)} />
        </>
      }
    >
      <ConnectionLight connection={connection} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{computer.name}</span>
        <span className={cn('truncate text-xs text-muted-foreground', !outdated && 'font-mono')}>
          {outdated ? t.computers.states[connection] : computer.address}
        </span>
      </span>
    </Row>
  )
}

/** The computers this one connects to, and the button that adds one. */
function OtherComputersGroup({ remote }: { remote: RemoteState }) {
  const t = useMessages()
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  return (
    <Group
      title={t.computers.others}
      testId="other-computers"
      action={
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2.5"
          onClick={() => openAddComputer()}
          data-testid="add-computer"
        >
          <Icon icon={PlusSignIcon} />
          {t.computers.addComputerButton}
        </Button>
      }
    >
      {remote.computers.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t.computers.none}</p>
      ) : (
        remote.computers.map((computer) => <OtherComputer key={computer.id} computer={computer} />)
      )}
    </Group>
  )
}

/**
 * The settings' Computers page: this computer's sharing with the user's
 * other devices, the ones paired with it, and the computers it connects to.
 */
export function ComputersPage() {
  const t = useMessages()
  const remote = useRemoteStore((state) => state.remote)
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="computers-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.computers}</h1>
          {remote !== null && (
            <>
              <ThisComputerGroup remote={remote} />
              <PairedGroup remote={remote} />
              <OtherComputersGroup remote={remote} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

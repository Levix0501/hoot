import { Delete02Icon, EllipsisIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { useId, useState } from 'react'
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
import {
  SettingsCard,
  SettingsColumn,
  SettingsItem,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from './settings-column'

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
    <SettingsRow
      label={t.computers.relay}
      htmlFor={inputId}
      status={
        relay !== null && (
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <ConnectionLight connection={relay.connection} />
            <span aria-hidden>{t.computers.states[relay.connection]}</span>
          </span>
        )
      }
      testId="relay"
    >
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
        className="font-mono text-sm"
        data-testid="relay-address"
      />
    </SettingsRow>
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
  const { sharing } = remote
  return (
    <SettingsSection title={thisComputerName(api.platform)} testId="this-computer">
      <SettingsCard>
        <SettingsItem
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
        </SettingsItem>
        <SettingsSwitch
          checked={sharing.on}
          onCheckedChange={(on) => void setSharing(on)}
          testId="sharing-switch"
        >
          {t.computers.allow}
        </SettingsSwitch>
        {sharing.status === 'failed' && (
          <SettingsItem testId="sharing-failed">
            <span className="min-w-0 font-normal text-destructive">{sharing.error}</span>
          </SettingsItem>
        )}
        {sharing.status === 'listening' && <RelayRow relay={sharing.relay} />}
      </SettingsCard>
    </SettingsSection>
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
    <SettingsSection title={pairedTitle(api.platform)} testId="paired">
      <SettingsCard>
        {remote.paired.map((paired) => (
          <SettingsItem
            key={paired.id}
            testId="paired-computer"
            action={<RowMenu name={paired.name} onRemove={() => removePairedComputer(paired.id)} />}
          >
            <ConnectionLight connection={paired.connected ? 'connected' : 'offline'} />
            <span className="min-w-0 truncate">{paired.name}</span>
          </SettingsItem>
        ))}
      </SettingsCard>
    </SettingsSection>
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
    <SettingsItem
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
        <span
          className={cn(
            'truncate text-xs font-normal text-muted-foreground',
            !outdated && 'font-mono',
          )}
        >
          {outdated ? t.computers.states[connection] : computer.address}
        </span>
      </span>
    </SettingsItem>
  )
}

/** The computers this one connects to, and the button that adds one. */
function OtherComputersGroup({ remote }: { remote: RemoteState }) {
  const t = useMessages()
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  return (
    <SettingsSection
      title={t.computers.others}
      testId="other-computers"
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => openAddComputer()}
          data-testid="add-computer"
        >
          <Icon icon={PlusSignIcon} />
          {t.computers.addComputerButton}
        </Button>
      }
    >
      <SettingsCard>
        {remote.computers.length === 0 ? (
          <SettingsItem>
            <span className="font-normal text-muted-foreground">{t.computers.none}</span>
          </SettingsItem>
        ) : (
          remote.computers.map((computer) => (
            <OtherComputer key={computer.id} computer={computer} />
          ))
        )}
      </SettingsCard>
    </SettingsSection>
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
    <SettingsColumn title={t.settings.nav.computers} testId="computers-page">
      {remote !== null && (
        <>
          <ThisComputerGroup remote={remote} />
          <PairedGroup remote={remote} />
          <OtherComputersGroup remote={remote} />
        </>
      )}
    </SettingsColumn>
  )
}

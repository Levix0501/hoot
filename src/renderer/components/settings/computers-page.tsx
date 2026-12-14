import { useId, type ReactNode } from 'react'
import type { RemoteComputer, RemoteState } from '../../../shared/remote'
import { api } from '../../lib/api'
import { cn } from '../../lib/utils'
import { useRemoteStore } from '../../store/remote-store'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { Switch } from '../ui/switch'

/** A titled box of rows, with a button at the title's right end, if any. */
function Group({
  title,
  action,
  children,
  testId,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  testId: string
}) {
  const heading = useId()
  return (
    <section className="flex flex-col gap-2" aria-labelledby={heading} data-testid={testId}>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2 id={heading} className="text-sm font-medium">
          {title}
        </h2>
        {action}
      </div>
      <div className="flex flex-col divide-y overflow-hidden rounded-xl border">{children}</div>
    </section>
  )
}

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

const CONNECTION_TEXT: Record<RemoteComputer['connection'], string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  offline: 'Offline',
  unpaired: 'Unpaired',
  'update-here': 'Update Hoot here',
  'update-there': 'Update Hoot there',
}

function ConnectionText({ connection }: { connection: RemoteComputer['connection'] }) {
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
      data-testid="connection-text"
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
      {CONNECTION_TEXT[connection]}
    </span>
  )
}

/**
 * This computer as a host: whether other computers may connect, the
 * addresses they reach it at, and the button that shows a code to pair one.
 */
function ThisComputerGroup({ remote }: { remote: RemoteState }) {
  const setSharing = useRemoteStore((state) => state.setSharing)
  const openPairing = useRemoteStore((state) => state.openPairing)
  const switchId = useId()
  const { sharing } = remote
  return (
    <Group title={api.thisComputer} testId="this-computer">
      <label className="flex min-h-12 items-center gap-4 px-4 py-2.5" htmlFor={switchId}>
        <span className="min-w-0 flex-1 text-sm">Allow other computers to connect</span>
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
      {sharing.status === 'listening' && (
        <>
          <Row>
            <span className="flex-1">Address</span>
            <span className="flex flex-col items-end" data-testid="sharing-addresses">
              {sharing.addresses.map((address) => (
                <span key={address} className="font-mono text-sm select-text">
                  {address}
                </span>
              ))}
            </span>
          </Row>
          <Row
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={openPairing}
                data-testid="pair-a-computer"
              >
                Pair a Computer…
              </Button>
            }
          >
            <span className="flex-1">Pairing code</span>
          </Row>
        </>
      )}
    </Group>
  )
}

/** What the settings call this computer, inside a sentence: "this Mac", "this PC". */
function inSentence(thisComputer: string): string {
  return thisComputer === 'This Computer' ? 'this computer' : thisComputer.replace(/^This/, 'this')
}

/** The computers that paired with this one, each of which can be removed. */
function PairedGroup({ remote }: { remote: RemoteState }) {
  const removePairedComputer = useRemoteStore((state) => state.removePairedComputer)
  if (remote.paired.length === 0) return null
  return (
    <Group title={`Paired with ${inSentence(api.thisComputer)}`} testId="paired">
      {remote.paired.map((paired) => (
        <Row
          key={paired.id}
          testId="paired-computer"
          action={
            <Button variant="outline" size="sm" onClick={() => removePairedComputer(paired.id)}>
              Remove
            </Button>
          }
        >
          <span className="min-w-0 truncate">{paired.name}</span>
          {paired.connected && <ConnectionText connection="connected" />}
        </Row>
      ))}
    </Group>
  )
}

/** The computers this one connects to, and the button that adds one. */
function OtherComputersGroup({ remote }: { remote: RemoteState }) {
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  const reconnectComputer = useRemoteStore((state) => state.reconnectComputer)
  const removeComputer = useRemoteStore((state) => state.removeComputer)
  return (
    <Group
      title="Other computers"
      testId="other-computers"
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => openAddComputer()}
          data-testid="add-computer"
        >
          Add Computer
        </Button>
      }
    >
      {remote.computers.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No computers</p>
      ) : (
        remote.computers.map((computer) => (
          <Row
            key={computer.id}
            testId="other-computer"
            action={
              <>
                {computer.connection === 'unpaired' ? (
                  <Button variant="outline" size="sm" onClick={() => openAddComputer(computer)}>
                    Pair Again…
                  </Button>
                ) : (
                  (computer.connection === 'offline' || computer.connection === 'update-there') && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => reconnectComputer(computer.id)}
                    >
                      Reconnect
                    </Button>
                  )
                )}
                <Button variant="outline" size="sm" onClick={() => removeComputer(computer.id)}>
                  Remove
                </Button>
              </>
            }
          >
            <span className="min-w-0 truncate">{computer.name}</span>
            <span className="min-w-0 shrink-[2] truncate font-mono text-xs text-muted-foreground">
              {computer.address}
            </span>
            <ConnectionText connection={computer.connection} />
          </Row>
        ))
      )}
    </Group>
  )
}

/**
 * The settings' Computers page: this computer's sharing with the user's
 * other computers, the ones paired with it, and the ones it connects to.
 */
export function ComputersPage() {
  const remote = useRemoteStore((state) => state.remote)
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="computers-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">Computers</h1>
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

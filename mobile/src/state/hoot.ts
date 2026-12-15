import * as Device from 'expo-device'
import { File, Paths } from 'expo-file-system'
import { AppState } from 'react-native'
import { z } from 'zod'
import { parseAddress } from '../../../src/shared/remote'
import { nativeTransport, phoneFingerprint, randomBytes } from '../native/tls'
import type { OpenError } from '../remote/channel'
import { pairAsClient, type PairingFailure } from '../remote/pairing'
import { PAIRING_PROTOCOL } from '../remote/protocol'
import { ComputerClient } from './computer-client'
import { emptyView, useHoot, type PairedComputer } from './store'

/**
 * The phone's computers: those it paired with, kept in a file of the app's
 * own, each with its connection while the app is in the foreground.
 */

const pairedComputer = z.object({
  id: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().max(1_000),
  host: z.string().min(1).max(1_000),
  port: z.number().int().min(1).max(65_535),
})

const file = () => new File(Paths.document, 'computers.json')

const clients = new Map<string, ComputerClient>()

/** The name the phone gives itself, as computers list it. */
function phoneName(): string {
  return Device.deviceName ?? Device.modelName ?? 'Phone'
}

function save(computers: PairedComputer[]): void {
  try {
    file().write(JSON.stringify(computers))
  } catch {
    // Kept until the app quits: the next change saves them again.
  }
}

function read(): PairedComputer[] {
  try {
    const kept = file()
    if (!kept.exists) return []
    const parsed = z.array(z.unknown()).safeParse(JSON.parse(kept.textSync()))
    if (!parsed.success) return []
    return parsed.data.flatMap((item) => {
      const computer = pairedComputer.safeParse(item)
      return computer.success ? [computer.data] : []
    })
  } catch {
    return []
  }
}

function setComputers(computers: PairedComputer[]): void {
  useHoot.setState({ computers })
  save(computers)
}

function connect(computer: PairedComputer): void {
  clients.get(computer.id)?.stop()
  useHoot.setState((state) => ({
    views: { ...state.views, [computer.id]: emptyView(computer.name) },
  }))
  const client = new ComputerClient(computer, nativeTransport, phoneName, (name) => {
    setComputers(
      useHoot
        .getState()
        .computers.map((candidate) =>
          candidate.id === computer.id ? { ...candidate, name } : candidate,
        ),
    )
  })
  clients.set(computer.id, client)
  client.start()
  client.setActive(AppState.currentState === 'active' || AppState.currentState === 'unknown')
}

let started = false

/** Reads the paired computers and connects to them; the connections follow the app's state. */
export function startHoot(): void {
  if (started) return
  started = true
  const computers = read()
  useHoot.setState({ loaded: true, computers })
  for (const computer of computers) connect(computer)
  AppState.addEventListener('change', (state) => {
    const active = state === 'active'
    for (const client of clients.values()) {
      client.setActive(active)
      if (active) client.focused()
    }
  })
}

export function clientOf(computerId: string): ComputerClient | undefined {
  return clients.get(computerId)
}

/** Why pairing failed. */
export type PairError = PairingFailure | OpenError | 'invalid-address'

export type PairResult = { ok: true; computer: PairedComputer } | { ok: false; error: PairError }

/**
 * Pairs with the computer at `address` with the code it shows, and connects
 * to it: a computer paired before is paired anew, in its place.
 */
export async function pair(address: string, code: string): Promise<PairResult> {
  const parsed = parseAddress(address)
  if (parsed === null) return { ok: false, error: 'invalid-address' }
  const fingerprint = await phoneFingerprint()
  const opened = await nativeTransport.open({ ...parsed, protocol: PAIRING_PROTOCOL })
  if (!opened.ok) return opened
  const { channel } = opened
  try {
    const outcome = await pairAsClient(channel, {
      code,
      name: phoneName(),
      fingerprint,
      random: randomBytes,
    })
    if (!outcome.ok) return outcome
    const computer: PairedComputer = {
      id: channel.fingerprint,
      name: outcome.hostName,
      host: parsed.host,
      port: parsed.port,
    }
    const others = useHoot.getState().computers.filter((candidate) => candidate.id !== computer.id)
    setComputers([...others, computer])
    connect(computer)
    return { ok: true, computer }
  } finally {
    channel.close()
  }
}

/** Forgets a computer: the phone no longer connects to it. */
export function removeComputer(id: string): void {
  clients.get(id)?.stop()
  clients.delete(id)
  setComputers(useHoot.getState().computers.filter((computer) => computer.id !== id))
  useHoot.setState((state) => {
    const { [id]: _removed, ...views } = state.views
    return { views }
  })
}

/** Tries a computer again now, as after the user fixed what kept it away. */
export function reconnect(id: string): void {
  clients.get(id)?.reconnect()
}

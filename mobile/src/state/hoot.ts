import * as Device from 'expo-device'
import { File, Paths } from 'expo-file-system'
import { AppState } from 'react-native'
import { messages } from '../../../src/shared/i18n/messages'
import type { PairingTarget } from '../../../src/shared/remote'
import { nativeTransport, phoneFingerprint, randomBytes } from '../native/tls'
import type { OpenError } from '../remote/channel'
import { pairAt, type PairingFailure, type PairingPlace } from '../remote/pairing'
import { ComputerClient } from './computer-client'
import { keptHosts, readComputers } from './paired'
import { emptyView, useHoot, type PairedComputer } from './store'

/**
 * The phone's computers: those it paired with, kept in a file of the app's
 * own, each with its connection while the app is in the foreground.
 */

const file = () => new File(Paths.document, 'computers.json')

const clients = new Map<string, ComputerClient>()

/** The name the phone gives itself, as computers list it. */
function phoneName(): string {
  return Device.deviceName ?? Device.modelName ?? messages().phone.name
}

function save(computers: PairedComputer[]): void {
  try {
    // Not `write`, which is asynchronous: of two changes saved together, Android
    // would leave either in the file, or a mix of both.
    file().writeSync(JSON.stringify(computers))
  } catch {
    // Kept until the app quits: the next change saves them again.
  }
}

function read(): PairedComputer[] {
  try {
    const kept = file()
    return kept.exists ? readComputers(kept.textSync()) : []
  } catch {
    return []
  }
}

function setComputers(computers: PairedComputer[]): void {
  useHoot.setState({ computers })
  save(computers)
}

/** Changes what the phone keeps of a computer, while it is paired, and saves it if it changed. */
function changeComputer(id: string, change: (computer: PairedComputer) => PairedComputer): void {
  const { computers } = useHoot.getState()
  const kept = computers.find((computer) => computer.id === id)
  if (kept === undefined) return
  const changed = change(kept)
  if (JSON.stringify(changed) === JSON.stringify(kept)) return
  setComputers(computers.map((computer) => (computer.id === id ? changed : computer)))
}

function connect(computer: PairedComputer): void {
  clients.get(computer.id)?.stop()
  useHoot.setState((state) => ({
    views: { ...state.views, [computer.id]: emptyView(computer.name) },
  }))
  const client = new ComputerClient(computer, nativeTransport, phoneName, {
    where: () => useHoot.getState().computers.find((kept) => kept.id === computer.id) ?? computer,
    named: (name) => changeComputer(computer.id, (kept) => ({ ...kept, name })),
    located: (told, reached) =>
      changeComputer(computer.id, (kept) => ({
        ...kept,
        hosts: keptHosts(kept.hosts, told, reached),
      })),
    relayed: (relay) => changeComputer(computer.id, (kept) => ({ ...kept, relay })),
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
export type PairError = PairingFailure | OpenError | 'invalid-address' | 'invalid-link'

export type PairResult = { ok: true; computer: PairedComputer } | { ok: false; error: PairError }

/**
 * Pairs with the computer at `place` with the code it shows, and connects
 * to it: a computer paired before is paired anew, in its place. The phone
 * keeps every address it was given, and its relay, as a QR code gives them.
 */
export async function pair(place: PairingPlace, code: string): Promise<PairResult> {
  const fingerprint = await phoneFingerprint()
  const outcome = await pairAt(nativeTransport, place, {
    code,
    name: phoneName(),
    fingerprint,
    random: randomBytes,
  })
  if (!outcome.ok) return outcome
  const computer: PairedComputer = {
    id: outcome.fingerprint,
    name: outcome.hostName,
    hosts: [...new Set([...(outcome.host === null ? [] : [outcome.host]), ...place.hosts])],
    port: place.port,
    relay: place.relay ? { host: place.relay.host, port: place.relay.port } : null,
  }
  const others = useHoot.getState().computers.filter((candidate) => candidate.id !== computer.id)
  // The computer just paired with is the one whose tasks show.
  setComputers([computer, ...others])
  connect(computer)
  return { ok: true, computer }
}

/**
 * Pairs with the computer whose link `target` was read from, as its QR code
 * holds it. A code that is wrong by now ran out: no one mistyped the link's.
 */
export async function pairByLink(target: PairingTarget): Promise<PairResult> {
  const result = await pair(target, target.code)
  return !result.ok && result.error === 'wrong-code' ? { ok: false, error: 'expired' } : result
}

/**
 * The computer the phone shows the tasks of: the first of those it paired
 * with, which another becomes once the user chose it.
 */
export function chooseComputer(id: string): void {
  const { computers } = useHoot.getState()
  const chosen = computers.find((computer) => computer.id === id)
  if (chosen === undefined || computers[0] === chosen) return
  setComputers([chosen, ...computers.filter((computer) => computer !== chosen)])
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

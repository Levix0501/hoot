import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import { promisify } from 'node:util'
import {
  parseRelayAddress,
  type AddComputerResult,
  type RemoteProject,
  type RemoteState,
} from '../../shared/remote'
import { cleanName } from './pairing'
import { RemoteComputers } from './remote-computers'
import { RemoteHost, type HostApi, type RemoteHostOptions } from './remote-host'
import type { HostEvents } from './remote-protocol'
import { RemoteStore } from './remote-store'

const execFileAsync = promisify(execFile)

/** This computer's name as the user gave it: on macOS the one in Sharing settings. */
async function computerName(): Promise<string> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--get', 'ComputerName'], {
        timeout: 2_000,
      })
      if (stdout.trim() !== '') return cleanName(stdout)
    } catch {
      // The host name below.
    }
  }
  return cleanName(os.hostname().replace(/\.local$/i, ''))
}

export interface RemoteServiceOptions {
  /** Where the settings and this computer's certificate are kept: the user data directory. */
  directory: string
  /** The projects this computer lists to the others. */
  listProjects(): RemoteProject[]
  /**
   * Whether this computer has a session of its own, saved or not, by an id,
   * which none of another computer's may then have.
   */
  isLocal?(id: string): boolean
  /** For tests: what the host is given besides. */
  host?: Pick<RemoteHostOptions, 'allowSource' | 'ports' | 'addresses' | 'platform' | 'windowsPty'>
  /** For tests: this computer's name. */
  name?: string
  /** For tests: how long a call to another computer may wait for its answer. */
  callTimeoutMs?: number
}

/**
 * Hoot on the user's other computers: this one as their host, while sharing
 * is on, and the ones this one connects to.
 */
export class RemoteService extends EventEmitter<{ changed: []; paired: [name: string] }> {
  private readonly store: RemoteStore
  private readonly host: RemoteHost
  /** The computers this one connects to, and what the window shows of their projects. */
  readonly computers: RemoteComputers
  private name: string
  /** Whether it stopped: Hoot quits, also while it starts. */
  private stopped = false

  constructor(private readonly options: RemoteServiceOptions) {
    super()
    this.store = new RemoteStore(options.directory)
    this.name = cleanName(options.name ?? os.hostname().replace(/\.local$/i, ''))
    this.host = new RemoteHost({
      store: this.store,
      listProjects: options.listProjects,
      name: () => this.name,
      ...options.host,
    })
    this.computers = new RemoteComputers({
      store: this.store,
      name: () => this.name,
      isLocal: options.isLocal,
      callTimeoutMs: options.callTimeoutMs,
    })
    this.host.on('changed', () => this.emit('changed'))
    this.host.on('paired', (name) => this.emit('paired', name))
    this.computers.on('changed', () => this.emit('changed'))
  }

  async start(): Promise<void> {
    if (this.options.name === undefined) this.name = await computerName()
    if (this.stopped) return
    if (this.store.sharing) await this.host.start()
    if (this.stopped) return
    this.computers.start()
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.computers.stop()
    await this.host.stop()
  }

  getState(): RemoteState {
    return {
      sharing: this.host.state(),
      paired: this.host.pairedComputers(),
      computers: this.computers.list(),
    }
  }

  async setSharing(on: boolean): Promise<void> {
    this.store.setSharing(on)
    if (on && !this.stopped) await this.host.start()
    else await this.host.stop()
  }

  /**
   * Sets the relay this computer is reached through from other networks, by
   * its address as the user typed it; `''` for none. Says whether it is one.
   */
  setRelay(text: string): boolean {
    const address = parseRelayAddress(text)
    if (address === null && text.trim() !== '') return false
    this.host.setRelay(address)
    return true
  }

  startPairing(): void {
    this.host.startPairing()
  }

  stopPairing(linkCopied?: boolean): void {
    this.host.stopPairing(linkCopied)
  }

  removePaired(id: string): void {
    this.host.removePaired(id)
  }

  addComputer(address: string, code: string, replacing?: string): Promise<AddComputerResult> {
    return this.computers.add(address, code, replacing)
  }

  addComputerByLink(link: string, replacing?: string): Promise<AddComputerResult> {
    return this.computers.addByLink(link, replacing)
  }

  removeComputer(id: string): void {
    this.computers.remove(id)
  }

  reconnectComputer(id: string): void {
    this.computers.reconnect(id)
  }

  /**
   * Tries again now to reach the computers that are offline, and connects to
   * the relay anew: after sleep, say.
   */
  reconnectOffline(): void {
    this.computers.reconnectOffline()
    this.host.reconnectRelay()
  }

  /** Lists this computer's projects again to the computers connected to it. */
  projectsChanged(): void {
    this.host.projectsChanged()
  }

  /** Lists this computer's scheduled tasks again to the computers connected to it. */
  scheduledTasksChanged(): void {
    this.host.scheduledTasksChanged()
  }

  /** What this computer does for the computers connected to it, from when it can. */
  setHostApi(api: HostApi): void {
    this.host.setApi(api)
  }

  /** Tells the computers connected to this one something that happened here. */
  readonly broadcast = <K extends keyof HostEvents>(
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void => {
    this.host.broadcast(event, ...args)
  }

  /** Tells the computers connected to this one something, except those whose viewers are in `excluded`. */
  readonly broadcastExcept = <K extends keyof HostEvents>(
    excluded: ReadonlySet<string>,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void => {
    this.host.broadcastExcept(excluded, event, ...args)
  }

  /** Tells one connected computer's window something meant for it alone (see `HostApi`). */
  readonly tell = <K extends keyof HostEvents>(
    viewer: string,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void => {
    this.host.tell(viewer, event, ...args)
  }

  /** Tells one paired computer something meant for it alone (see `HostApi`). */
  readonly tellComputer = <K extends keyof HostEvents>(
    computer: string,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void => {
    this.host.tellComputer(computer, event, ...args)
  }
}

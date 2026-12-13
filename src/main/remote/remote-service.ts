import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import { promisify } from 'node:util'
import type { AddComputerResult, RemoteProject, RemoteState } from '../../shared/remote'
import { cleanName } from './pairing'
import { RemoteComputers } from './remote-computers'
import { RemoteHost, type RemoteHostOptions } from './remote-host'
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
  /** For tests: what the host is given besides. */
  host?: Pick<RemoteHostOptions, 'allowSource' | 'ports'>
  /** For tests: this computer's name. */
  name?: string
}

/**
 * Hoot on the user's other computers: this one as their host, while sharing
 * is on, and the ones this one connects to.
 */
export class RemoteService extends EventEmitter<{ changed: []; paired: [name: string] }> {
  private readonly store: RemoteStore
  private readonly host: RemoteHost
  private readonly computers: RemoteComputers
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
    this.computers = new RemoteComputers({ store: this.store, name: () => this.name })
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

  startPairing(): void {
    this.host.startPairing()
  }

  stopPairing(): void {
    this.host.stopPairing()
  }

  removePaired(id: string): void {
    this.host.removePaired(id)
  }

  addComputer(address: string, code: string, replacing?: string): Promise<AddComputerResult> {
    return this.computers.add(address, code, replacing)
  }

  removeComputer(id: string): void {
    this.computers.remove(id)
  }

  reconnectComputer(id: string): void {
    this.computers.reconnect(id)
  }

  /** Tries again now to reach the computers that are offline: after sleep, say. */
  reconnectOffline(): void {
    this.computers.reconnectOffline()
  }

  /** Lists this computer's projects again to the computers connected to it. */
  projectsChanged(): void {
    this.host.projectsChanged()
  }
}

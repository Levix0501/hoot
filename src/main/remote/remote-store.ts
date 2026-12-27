import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Conf from 'conf'
import { z } from 'zod'
import { messages } from '../../shared/i18n/messages'
import {
  formatRelayAddress,
  MAX_REMOTE_SLOT,
  parseRelayAddress,
  type RemoteAddress,
  type RemoteProject,
} from '../../shared/remote'
import { certificateDer, fingerprintOf, makeCertificate, type Certificate } from './certificate'
import { remoteProjects } from './remote-protocol'

/** A computer that paired with this one, as it is kept. */
export interface StoredPaired {
  /** The SHA-256 fingerprint of its certificate, in hex. */
  id: string
  name: string
  pairedAt: number
}

/** A computer this one connects to, as it is kept, with its projects as last listed. */
export interface StoredComputer {
  /** The SHA-256 fingerprint of its certificate, in hex. */
  id: string
  /** The number its ids take in the window, which no other computer added here had (see `remoteId`). */
  slot: number
  name: string
  host: string
  port: number
  addedAt: number
  projects: RemoteProject[]
}

/** This computer's certificate, with its key and its fingerprint. */
export interface Identity extends Certificate {
  fingerprint: string
}

interface StoredSettings {
  /** Whether other computers may connect to this one. */
  remoteSharing?: boolean
  /** The port this computer last listened on for them. */
  remotePort?: number
  /** The relay it is reached through from other networks (see `formatRelayAddress`). */
  remoteRelay?: string
  remotePaired?: StoredPaired[]
  remoteComputers?: StoredComputer[]
  /** The lowest slot no computer added here had (see `StoredComputer.slot`). */
  remoteNextSlot?: number
}

const fingerprint = z.string().regex(/^[0-9a-f]{64}$/)
const storedPaired = z.object({ id: fingerprint, name: z.string(), pairedAt: z.number() })
const slot = z.number().int().min(1).max(MAX_REMOTE_SLOT)
const storedComputer = z.object({
  id: fingerprint,
  slot,
  name: z.string(),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65_535),
  addedAt: z.number(),
  projects: remoteProjects.catch([]),
})

/** The entries of a kept list that can be read; the others are dropped. */
function readList<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const parsed = schema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

const certificateFile = z.object({ key: z.string(), cert: z.string() })

/** The certificate and key a file of them holds, or `null` if it holds none. */
function readIdentity(text: string): Identity | null {
  try {
    const parsed = certificateFile.safeParse(JSON.parse(text))
    if (!parsed.success) return null
    crypto.createPrivateKey(parsed.data.key)
    return { ...parsed.data, fingerprint: fingerprintOf(certificateDer(parsed.data.cert)) }
  } catch {
    return null
  }
}

/** Whether a computer was kept before computers had slots. */
function lacksSlot(entry: unknown): boolean {
  return typeof entry === 'object' && entry !== null && !('slot' in entry)
}

/**
 * What this computer keeps about its other computers: in `settings.json` in
 * the user data directory, beside the other settings, whether others may
 * connect, the port it listens on, its relay, the computers that paired
 * with it and the ones it connects to; and in a file of its own, readable
 * only by the user, its certificate and key, made the first time they are
 * needed.
 */
export class RemoteStore {
  private readonly config: Conf<StoredSettings>
  private identityCache: Identity | null = null

  constructor(private readonly directory: string) {
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    this.giveSlots()
  }

  get sharing(): boolean {
    return this.config.get('remoteSharing') === true
  }

  setSharing(on: boolean): void {
    this.save(() => this.config.set('remoteSharing', on))
  }

  get port(): number | null {
    const port = this.config.get('remotePort')
    return typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65_536
      ? port
      : null
  }

  setPort(port: number): void {
    if (port !== this.port) this.save(() => this.config.set('remotePort', port))
  }

  get relay(): RemoteAddress | null {
    const relay = this.config.get('remoteRelay')
    return typeof relay === 'string' ? parseRelayAddress(relay) : null
  }

  setRelay(relay: RemoteAddress | null): void {
    this.save(() => {
      if (relay === null) this.config.delete('remoteRelay')
      else this.config.set('remoteRelay', formatRelayAddress(relay))
    })
  }

  paired(): StoredPaired[] {
    return readList(this.config.get('remotePaired'), storedPaired)
  }

  /** Keeps a computer that paired, in the place of one with its id. */
  addPaired(paired: StoredPaired): void {
    const others = this.paired().filter((known) => known.id !== paired.id)
    this.save(() => this.config.set('remotePaired', [...others, paired]))
  }

  removePaired(id: string): void {
    this.save(() =>
      this.config.set(
        'remotePaired',
        this.paired().filter((known) => known.id !== id),
      ),
    )
  }

  computers(): StoredComputer[] {
    return readList(this.config.get('remoteComputers'), storedComputer)
  }

  /**
   * Keeps a computer in the place of the one with the id `replacing`, its
   * own by default, or else after the others.
   */
  saveComputer(computer: StoredComputer, replacing = computer.id): void {
    const computers = this.computers().filter(
      (known) => known.id !== computer.id || known.id === replacing,
    )
    const index = computers.findIndex((known) => known.id === replacing)
    if (index === -1) computers.push(computer)
    else computers[index] = computer
    this.save(() => this.config.set('remoteComputers', computers))
  }

  /**
   * A slot for a computer added now, which no computer added here had
   * before: the ids of one removed never come back as another's.
   */
  newSlot(): number {
    const given = this.firstFreeSlot()
    if (given > MAX_REMOTE_SLOT) throw new Error(messages().computers.tooMany)
    this.save(() => this.config.set('remoteNextSlot', given + 1))
    return given
  }

  removeComputer(id: string): void {
    this.save(() =>
      this.config.set(
        'remoteComputers',
        this.computers().filter((known) => known.id !== id),
      ),
    )
  }

  /**
   * This computer's certificate and key, made and kept the first time they
   * are asked for. The computers paired with this one know it by them: a
   * file that cannot be read now, but may be later, is not replaced.
   */
  identity(): Identity {
    if (this.identityCache !== null) return this.identityCache
    const file = path.join(this.directory, 'remote-identity.json')
    let text: string | null = null
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    let identity = text === null ? null : readIdentity(text)
    if (identity === null) {
      // Kept aside, should someone want what it held.
      if (text !== null) fs.renameSync(file, `${file}.unreadable`)
      const certificate = makeCertificate()
      fs.mkdirSync(this.directory, { recursive: true })
      const temporary = `${file}.${process.pid}.tmp`
      fs.writeFileSync(temporary, JSON.stringify(certificate), { mode: 0o600 })
      fs.renameSync(temporary, file)
      identity = { ...certificate, fingerprint: fingerprintOf(certificateDer(certificate.cert)) }
    }
    this.identityCache = identity
    return identity
  }

  /** The lowest slot that no computer added here had. */
  private firstFreeSlot(): number {
    const next = slot.safeParse(this.config.get('remoteNextSlot'))
    const taken = Math.max(0, ...this.computers().map((computer) => computer.slot))
    return Math.max(next.success ? next.data : 1, taken + 1)
  }

  /** Gives the computers kept before computers had slots theirs, in the order they are kept. */
  private giveSlots(): void {
    const kept: unknown = this.config.get('remoteComputers')
    if (!Array.isArray(kept)) return
    if (!kept.some(lacksSlot)) return
    let next = this.firstFreeSlot()
    const given = kept.map((entry: unknown) =>
      lacksSlot(entry) ? { ...(entry as object), slot: next++ } : entry,
    )
    this.save(() => {
      this.config.set('remoteComputers', given as StoredComputer[])
      this.config.set('remoteNextSlot', next)
    })
  }

  private save(write: () => void): void {
    try {
      write()
    } catch (error) {
      console.error('Could not save the settings of other computers:', error)
    }
  }
}

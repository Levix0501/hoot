import { EventEmitter } from 'node:events'
import { gt } from 'semver'
import type { UpdateState, UpdateStatus } from '../../shared/updates'
import type { AutomaticUpdatesStore } from '../settings/automatic-updates-store'
import type { Updater } from './updater'

export interface UpdateServiceOptions {
  /** `null` for a Hoot that does not update itself, such as one built from source. */
  updater: Updater | null
  /** Whether newer versions download by themselves, as the user set it. */
  automatic: Pick<AutomaticUpdatesStore, 'on' | 'setOn'>
  /**
   * Restarts Hoot into the downloaded update by calling `install`, which quits
   * Hoot, once that loses no running session the user wants to keep.
   */
  restart(install: () => void): void
}

/** How long Hoot waits between looks for a newer version, after the one when it starts. */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000

/**
 * How long the user, having asked for the update, waits for the look that
 * comes first. A look takes a few seconds; without an answer by then, as on a
 * slow network, Hoot goes on with the newest version it knows.
 */
export const LOOK_LIMIT_MS = 10 * 1000

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Waits for a promise, for so many milliseconds at most. */
async function atMost(promise: Promise<void>, ms: number): Promise<void> {
  const limit = Promise.withResolvers<void>()
  const timer = setTimeout(limit.resolve, ms)
  await Promise.race([promise, limit.promise])
  clearTimeout(timer)
}

/** Whether a version found takes the place of what Hoot has. */
function supersedes(found: string, state: UpdateState): boolean {
  switch (state.kind) {
    case 'none':
    case 'available':
      return true
    // For a minute or two after a release, GitHub still answers with the one
    // before every now and then.
    case 'downloaded':
      return gt(found, state.version)
    // The look took longer than the user waited for it.
    case 'downloading':
    case 'restarting':
      return false
  }
}

/**
 * Keeps Hoot up to date with the releases published on GitHub. It looks for a
 * newer version when Hoot starts, every hour after, and when asked to, and
 * downloads the one it finds, unless the user turned that off; one that comes
 * out later takes its place. Once the user asks for the update, it looks once
 * more, as the version it has need not be the newest any longer, downloads the
 * newest unless it has, and restarts Hoot into it.
 *
 * `changed` says where it is with all of this; `failed` says why the update
 * the user asked for could not be downloaded or installed. A failed look, and
 * a failed download the user did not ask for, are told by `changed` only: the
 * next look tries again.
 */
export class UpdateService extends EventEmitter<{
  changed: [status: UpdateStatus]
  failed: [message: string]
}> {
  private current: UpdateStatus
  /** The look in progress, which every request for one meanwhile shares. */
  private looking: Promise<void> | null = null
  /** The download in progress; `ended` settles once it has, also when it failed. */
  private download: { ended: Promise<void>; controller: AbortController } | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(private readonly options: UpdateServiceOptions) {
    super()
    const { updater, automatic } = options
    this.current = {
      state: { kind: 'none' },
      check: { kind: updater ? 'idle' : 'unsupported' },
      asked: false,
      automatic: automatic.on,
    }
    // A failed look or download is told where it was begun as well; a failure
    // to install, once Hoot is restarting, is told only here.
    updater?.onError((error) => {
      const { state } = this.current
      if (state.kind !== 'restarting') return
      this.set({ state: { kind: 'available', version: state.version } })
      this.emit('failed', errorMessage(error))
    })
  }

  get status(): UpdateStatus {
    return this.current
  }

  /** Looks for a newer version now, and then every hour. */
  start(): void {
    if (!this.options.updater || this.timer) return
    void this.check()
    this.timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS)
    this.timer.unref()
  }

  /**
   * Looks for a newer version, unless one is being downloaded or installed;
   * while a look is in progress, waits for that one instead.
   */
  check(): Promise<void> {
    const { updater } = this.options
    const { kind } = this.current.state
    if (!updater || kind === 'downloading' || kind === 'restarting') return Promise.resolve()
    this.looking ??= this.look(updater).finally(() => {
      this.looking = null
    })
    return this.looking
  }

  private async look(updater: Updater): Promise<void> {
    this.set({ check: { kind: 'checking' } })
    let found: string | null
    try {
      found = await updater.look()
    } catch (error) {
      // Offline, say: electron-updater logs why, and Hoot looks again later.
      this.set({ check: { kind: 'failed', message: errorMessage(error) } })
      return
    }
    const { state, asked, automatic } = this.current
    const finished = { check: { kind: 'finished' } } as const
    if (found !== null && supersedes(found, state)) {
      // `install` waits for the look, and downloads the version itself.
      if (automatic && !asked) this.beginDownload(updater, found, finished)
      else this.set({ ...finished, state: { kind: 'available', version: found } })
    } else if (found === null && state.kind === 'available' && !asked) {
      // Its release was taken down, say.
      this.set({ ...finished, state: { kind: 'none' } })
    } else {
      this.set(finished)
    }
  }

  /**
   * Restarts Hoot into the newest version, once it is looked for and, unless
   * it is already, downloaded. Without an answer from the look it is the
   * newest that Hoot knows.
   */
  async install(): Promise<void> {
    const { updater, restart } = this.options
    const { state, asked } = this.current
    if (!updater || asked || state.kind === 'none' || state.kind === 'restarting') return
    this.set({ asked: true })
    // One that Hoot began by itself.
    await this.download?.ended
    if (!this.current.asked) return
    await atMost(this.check(), LOOK_LIMIT_MS)
    const known = this.current.state
    if (known.kind === 'available') {
      this.beginDownload(updater, known.version)
      await this.download?.ended
    }
    if (!this.current.asked) return
    restart(() => {
      const ready = this.current.state
      if (ready.kind !== 'downloaded') {
        // A newer version came out while Hoot asked whether to restart, and is
        // taking the place of this one.
        void this.install()
        return
      }
      this.set({ state: { kind: 'restarting', version: ready.version }, asked: false })
      updater.restart()
    })
    // Hoot asks first whether to restart; the user can say no.
    if (this.current.asked) this.set({ asked: false })
  }

  /**
   * Has newer versions download by themselves, beginning with one that is out
   * already, or only once the user asks for them, ending such a download.
   */
  async setAutomatic(on: boolean): Promise<void> {
    this.options.automatic.setOn(on)
    this.set({ automatic: on })
    if (!on) {
      if (!this.current.asked) this.download?.controller.abort()
      return
    }
    // One that turning it off has yet to end.
    await this.download?.ended
    await this.check()
  }

  /** Begins downloading a version, and makes another change to the status with it. */
  private beginDownload(
    updater: Updater,
    version: string,
    change: Partial<UpdateStatus> = {},
  ): void {
    const replacing = this.current.state.kind === 'downloaded'
    this.set({ ...change, state: { kind: 'downloading', version, percent: 0, replacing } })
    const controller = new AbortController()
    const ended = this.fetch(updater, version, controller.signal).finally(() => {
      this.download = null
    })
    this.download = { ended, controller }
  }

  private async fetch(updater: Updater, version: string, signal: AbortSignal): Promise<void> {
    try {
      await updater.download((percent) => this.progress(percent), signal)
      this.set({ state: { kind: 'downloaded', version } })
    } catch (error) {
      // The version downloaded before, which this one was to replace, need not
      // be there any longer.
      const state = { kind: 'available', version } as const
      if (signal.aborted || !this.current.asked) {
        this.set({ state })
        return
      }
      this.set({ state, asked: false })
      this.emit('failed', errorMessage(error))
    }
  }

  private progress(percent: number): void {
    const { state } = this.current
    if (state.kind !== 'downloading') return
    const whole = Math.min(100, Math.floor(percent))
    if (whole !== state.percent) this.set({ state: { ...state, percent: whole } })
  }

  private set(change: Partial<UpdateStatus>): void {
    this.current = { ...this.current, ...change }
    this.emit('changed', this.current)
  }
}

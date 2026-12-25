import { EventEmitter } from 'node:events'
import { unwatchFile, watchFile, type Stats } from 'node:fs'
import { entryLocation } from './folder-files'

/** How often a watched entry is looked at, in milliseconds. */
const LOOK_INTERVAL_MS = 1_000

export interface FileWatcherOptions {
  intervalMs?: number
  /** Where an entry of a folder is on disk, `null` for one not to follow: `entryLocation` unless given. */
  locate?(folder: string, entry: string): string | null
}

interface Watch {
  location: string
  listener: (current: Stats, previous: Stats) => void
}

/** Entries of a folder to follow, by their paths from it. */
export interface FollowedEntries {
  folder: string
  entries: readonly string[]
}

/**
 * Follows entries of the folders the window has files open of: their open
 * files, and the folders expanded in the file panel, whose entries change
 * when one is added, removed or renamed. `changed` reports an entry, by its
 * path from its folder, once it changed, appeared or went away, however that
 * happened: by an agent in a session, or outside Hoot.
 *
 * Each entry is looked at once a second with `fs.watchFile`, which polls the
 * entry's status and keeps no handle on it open: on Windows an open handle
 * would keep a worktree's folder from being renamed or deleted.
 */
export class FileWatcher extends EventEmitter<{ changed: [folder: string, entry: string] }> {
  /** What is watched of each folder, by its entries. */
  private readonly watches = new Map<string, Map<string, Watch>>()

  constructor(private readonly options: FileWatcherOptions = {}) {
    super()
  }

  /**
   * Follows `entries` of `folder`, in place of what was followed before, or
   * nothing for a `folder` of `null`.
   */
  watch(folder: string | null, entries: readonly string[]): void {
    this.watchAll(folder === null ? [] : [{ folder, entries }])
  }

  /** Follows entries of several folders, in place of what was followed before. */
  watchAll(followed: readonly FollowedEntries[]): void {
    const wanted = new Map(followed.map(({ folder, entries }) => [folder, new Set(entries)]))
    for (const [folder, watches] of this.watches) {
      for (const [entry, watch] of watches) {
        if (wanted.get(folder)?.has(entry)) continue
        unwatchFile(watch.location, watch.listener)
        watches.delete(entry)
      }
      if (watches.size === 0) this.watches.delete(folder)
    }
    for (const [folder, entries] of wanted) {
      for (const entry of entries) this.follow(folder, entry)
    }
  }

  /** Stops following anything, as Hoot quits. */
  dispose(): void {
    this.watchAll([])
  }

  private follow(folder: string, entry: string): void {
    const watches = this.watches.get(folder) ?? new Map<string, Watch>()
    if (watches.has(entry)) return
    const location = (this.options.locate ?? entryLocation)(folder, entry)
    if (location === null) return
    const listener = (current: Stats, previous: Stats) => {
      // Also called when the entry was only read.
      if (
        current.mtimeMs === previous.mtimeMs &&
        current.size === previous.size &&
        current.ino === previous.ino
      ) {
        return
      }
      this.emit('changed', folder, entry)
    }
    // It never keeps Hoot running by itself.
    const interval = this.options.intervalMs ?? LOOK_INTERVAL_MS
    watchFile(location, { interval, persistent: false }, listener)
    this.watches.set(folder, watches.set(entry, { location, listener }))
  }
}

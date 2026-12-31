import { CancellationToken, type AppUpdater, type ProgressInfo } from 'electron-updater'

/** Finds, downloads and installs newer versions of Hoot. */
export interface Updater {
  /** Looks for the newest version of Hoot; `null` when it is not newer than this one. */
  look(): Promise<string | null>
  /**
   * Downloads the version the latest look found, which takes the place of one
   * downloaded before, and tells `onProgress` how much has arrived, from 0 to
   * 100. Settles once Hoot can restart into it; aborting `signal` ends it.
   */
  download(onProgress: (percent: number) => void, signal: AbortSignal): Promise<void>
  /**
   * Quits Hoot, installs the version downloaded without showing the installer,
   * and opens Hoot again.
   */
  restart(): void
  /** Reports every error, also those that come after `restart` returned. */
  onError(listener: (error: Error) => void): void
}

/** What Hoot uses of electron-updater's `autoUpdater`. */
type ReleaseUpdater = Pick<
  AppUpdater,
  'autoDownload' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'on' | 'off'
>

/** What Hoot uses of Electron's own `autoUpdater`, which is Squirrel on macOS. */
type Squirrel = Pick<Electron.AutoUpdater, 'on' | 'off'>

/**
 * Waits for Squirrel to unpack, check and take the next version it is given.
 * `ready` settles once it has; `stop` ends the waiting.
 */
function awaitSquirrel(squirrel: Squirrel): { ready: Promise<void>; stop(): void } {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  // It can fail before anything waits for it.
  promise.catch(() => {})
  const taken = () => resolve()
  const failed = (error: Error) => reject(error)
  const refused = () => reject(new Error('Squirrel did not take the update.'))
  squirrel.on('update-downloaded', taken)
  squirrel.on('error', failed)
  squirrel.on('update-not-available', refused)
  return {
    ready: promise,
    stop() {
      squirrel.off('update-downloaded', taken)
      squirrel.off('error', failed)
      squirrel.off('update-not-available', refused)
    },
  }
}

/**
 * Finds newer versions among the releases published on GitHub, and downloads
 * and installs them with electron-updater. On macOS it hands each version it
 * downloaded to Squirrel, which installs it once Hoot quits, and takes the
 * download for done then. But Squirrel still has to unpack and check it, and
 * drops the version it was given before as it begins: restarting meanwhile
 * would install nothing. So there a download lasts until Squirrel is ready.
 */
export function releaseUpdater(updater: ReleaseUpdater, squirrel: Squirrel | null): Updater {
  // Hoot says when to download.
  updater.autoDownload = false
  return {
    async look() {
      const result = await updater.checkForUpdates()
      return result?.isUpdateAvailable ? result.updateInfo.version : null
    },
    async download(onProgress, signal) {
      const token = new CancellationToken()
      const cancel = () => token.cancel()
      const report = (progress: ProgressInfo) => onProgress(progress.percent)
      const waiting = squirrel && awaitSquirrel(squirrel)
      signal.addEventListener('abort', cancel)
      updater.on('download-progress', report)
      try {
        await updater.downloadUpdate(token)
        await waiting?.ready
      } finally {
        signal.removeEventListener('abort', cancel)
        updater.off('download-progress', report)
        waiting?.stop()
      }
    },
    // Silent, and opening Hoot again once installed: the installer on Windows
    // runs without its pages, where the finish page would otherwise open Hoot.
    restart: () => updater.quitAndInstall(true, true),
    onError: (listener) => void updater.on('error', listener),
  }
}

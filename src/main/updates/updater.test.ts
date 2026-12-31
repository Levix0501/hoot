import { EventEmitter } from 'node:events'
import type { AppUpdater } from 'electron-updater'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Stands in for electron-updater's token, whose `cancel` ends a download. */
class CancellationToken extends EventEmitter {
  cancel(): void {
    this.emit('cancel')
  }
}
vi.mock('electron-updater', () => ({ CancellationToken }))

const { releaseUpdater } = await import('./updater')

/** Stands in for electron-updater's `autoUpdater`. */
class FakeAppUpdater extends EventEmitter {
  autoDownload = true
  checkForUpdates = vi.fn<() => Promise<unknown>>(async () => null)
  downloadUpdate = vi.fn<(token: CancellationToken) => Promise<string[]>>(async () => [])
  quitAndInstall = vi.fn<(isSilent?: boolean, isForceRunAfter?: boolean) => void>()
}

let app: FakeAppUpdater
let squirrel: EventEmitter
/** The updater of Hoot on macOS, and on Windows, which has no Squirrel. */
const onMac = () =>
  releaseUpdater(app as unknown as AppUpdater, squirrel as unknown as Electron.AutoUpdater)
const onWindows = () => releaseUpdater(app as unknown as AppUpdater, null)

/** Whether a promise has settled by now. */
async function hasSettled(promise: Promise<unknown>): Promise<boolean> {
  const pending = Symbol('pending')
  const next = new Promise((resolve) => setImmediate(() => resolve(pending)))
  return (await Promise.race([promise.catch(() => {}), next])) !== pending
}

beforeEach(() => {
  app = new FakeAppUpdater()
  squirrel = new EventEmitter()
})

describe('releaseUpdater', () => {
  it('leaves it to Hoot when to download', () => {
    onWindows()
    expect(app.autoDownload).toBe(false)
  })

  it('finds the newest version only when it is newer than the one that runs', async () => {
    const updater = onWindows()
    const updateInfo = { version: '0.8.1' }
    app.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo })
    expect(await updater.look()).toBe('0.8.1')
    app.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo })
    expect(await updater.look()).toBeNull()
    // electron-updater does not look in a Hoot that is not packaged.
    app.checkForUpdates.mockResolvedValueOnce(null)
    expect(await updater.look()).toBeNull()
  })

  it('tells how much of a download has arrived, until it ends', async () => {
    const progress = vi.fn<(percent: number) => void>()
    app.downloadUpdate.mockImplementationOnce(async () => {
      app.emit('download-progress', { percent: 41.7 })
      return []
    })
    await onWindows().download(progress, new AbortController().signal)
    app.emit('download-progress', { percent: 50 })
    expect(progress.mock.calls).toEqual([[41.7]])
  })

  it('ends a download when told to', async () => {
    const controller = new AbortController()
    app.downloadUpdate.mockImplementationOnce(
      (token) =>
        new Promise((_resolve, reject) => {
          token.on('cancel', () => reject(new Error('cancelled')))
        }),
    )
    const download = onMac().download(() => {}, controller.signal)
    controller.abort()
    await expect(download).rejects.toThrow('cancelled')
  })

  it('has downloaded a version on macOS once Squirrel can install it', async () => {
    const download = onMac().download(() => {}, new AbortController().signal)
    expect(await hasSettled(download)).toBe(false)
    squirrel.emit('update-downloaded')
    await expect(download).resolves.toBeUndefined()
  })

  it('waits for Squirrel again with each version', async () => {
    const updater = onMac()
    const { signal } = new AbortController()
    const first = updater.download(() => {}, signal)
    squirrel.emit('update-downloaded')
    await first
    const second = updater.download(() => {}, signal)
    expect(await hasSettled(second)).toBe(false)
    squirrel.emit('update-downloaded')
    await expect(second).resolves.toBeUndefined()
  })

  it('has downloaded a version when Squirrel is done with it first', async () => {
    app.downloadUpdate.mockImplementationOnce(async () => {
      squirrel.emit('update-downloaded')
      return []
    })
    const download = onMac().download(() => {}, new AbortController().signal)
    await expect(download).resolves.toBeUndefined()
  })

  it('fails when Squirrel cannot install the version', async () => {
    const updater = onMac()
    const { signal } = new AbortController()
    // Electron's own events: an error nobody listens to would throw.
    squirrel.on('error', () => {})
    const refused = updater.download(() => {}, signal)
    squirrel.emit('error', new Error('Code signature did not pass validation'))
    await expect(refused).rejects.toThrow('Code signature did not pass validation')
    const ignored = updater.download(() => {}, signal)
    squirrel.emit('update-not-available')
    await expect(ignored).rejects.toThrow('Squirrel did not take the update.')
  })

  it('leaves nothing listening once a download ended, however it did', async () => {
    const updater = onMac()
    const { signal } = new AbortController()
    const done = updater.download(() => {}, signal)
    squirrel.emit('update-downloaded')
    await done
    app.downloadUpdate.mockRejectedValueOnce(new Error('offline'))
    await expect(updater.download(() => {}, signal)).rejects.toThrow('offline')
    expect(squirrel.eventNames()).toEqual([])
    expect(app.eventNames()).toEqual([])
  })

  it('restarts Hoot into the update without showing the installer, and reports what goes wrong', () => {
    const updater = onMac()
    const errors: string[] = []
    updater.onError((error) => errors.push(error.message))
    updater.restart()
    expect(app.quitAndInstall.mock.calls).toEqual([[true, true]])
    app.emit('error', new Error('No update available'))
    expect(errors).toEqual(['No update available'])
  })
})

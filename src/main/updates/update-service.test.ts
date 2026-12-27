import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../../shared/updates'
import { CHECK_INTERVAL_MS, LOOK_LIMIT_MS, UpdateService } from './update-service'
import type { Updater } from './updater'

/** Stands in for the releases on GitHub, and for downloading and installing them. */
class FakeUpdater implements Updater {
  /** The newest version released, or `null` when it is the one that runs. */
  released: string | null = null
  look = vi.fn<Updater['look']>(async () => this.released)
  download = vi.fn<Updater['download']>(async () => {})
  restart = vi.fn<Updater['restart']>()
  fail: (error: Error) => void = () => {}
  onError(listener: (error: Error) => void): void {
    this.fail = listener
  }

  /** Has the next look wait for the answer it returns. */
  holdLook() {
    const answer = Promise.withResolvers<string | null>()
    this.look.mockImplementationOnce(() => answer.promise)
    return answer
  }

  /** Has the next download wait until it is told how it goes; aborting it ends it. */
  holdDownload() {
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const held = { progress: (_percent: number) => {}, finish: resolve, fail: reject }
    this.download.mockImplementationOnce((onProgress, signal) => {
      held.progress = onProgress
      signal.addEventListener('abort', () => reject(new Error('cancelled')))
      return promise
    })
    return held
  }
}

function setup(options: { released?: string; automatic?: boolean } = {}) {
  const updater = new FakeUpdater()
  updater.released = options.released ?? null
  const restart = vi.fn<(install: () => void) => void>((install) => install())
  const automatic = {
    on: options.automatic ?? true,
    setOn: vi.fn<(on: boolean) => void>((on) => {
      automatic.on = on
    }),
  }
  const service = new UpdateService({ updater, automatic, restart })
  const statuses: UpdateStatus[] = []
  const failures: string[] = []
  service.on('changed', (status) => statuses.push(status))
  service.on('failed', (message) => failures.push(message))
  return { updater, restart, automatic, service, statuses, failures }
}

/** Waits until what was begun without waiting for it, such as a download, is where it can get. */
const settled = () => new Promise((resolve) => setImmediate(resolve))

/** What each status says, in short: how the look went, and the version there is. */
const steps = (statuses: UpdateStatus[]) =>
  statuses.map(({ check, state }) =>
    [
      check.kind,
      state.kind,
      ...('version' in state ? [state.version] : []),
      ...(state.kind === 'downloading' ? [`${state.percent}%`] : []),
    ].join(' '),
  )

afterEach(() => {
  vi.useRealTimers()
})

describe('UpdateService looking for a newer version', () => {
  it('does nothing without an updater, and says it does not look', async () => {
    const restart = vi.fn<(install: () => void) => void>()
    const automatic = { on: true, setOn: () => {} }
    const service = new UpdateService({ updater: null, automatic, restart })
    const changes = vi.fn<() => void>()
    service.on('changed', changes)
    service.start()
    await service.check()
    await service.install()
    expect(service.status).toEqual({
      state: { kind: 'none' },
      check: { kind: 'unsupported' },
      asked: false,
      automatic: true,
    })
    expect(changes).not.toHaveBeenCalled()
    expect(restart).not.toHaveBeenCalled()
  })

  it('has not looked before it is asked to', () => {
    const { service } = setup()
    expect(service.status).toMatchObject({ state: { kind: 'none' }, check: { kind: 'idle' } })
  })

  it('looks at once and then every hour', async () => {
    vi.useFakeTimers()
    const { updater, service } = setup()
    service.start()
    expect(updater.look).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS)
    expect(updater.look).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS)
    expect(updater.look).toHaveBeenCalledTimes(3)
  })

  it('is looking while the look runs, and has found nothing newer when it ends', async () => {
    const { service, statuses } = setup()
    await service.check()
    expect(steps(statuses)).toEqual(['checking none', 'finished none'])
  })

  it('tells why a look failed, in full, and looks again from the beginning', async () => {
    const { updater, service, statuses, failures } = setup()
    const message = '404 Not Found\nHeaders: {"server":"GitHub.com"}'
    updater.look.mockRejectedValueOnce(new Error(message))
    await expect(service.check()).resolves.toBeUndefined()
    expect(service.status).toMatchObject({
      state: { kind: 'none' },
      check: { kind: 'failed', message },
    })
    expect(failures).toEqual([])

    statuses.length = 0
    await service.check()
    expect(steps(statuses)).toEqual(['checking none', 'finished none'])
  })

  it('lets a look in progress serve every request for one meanwhile', async () => {
    const { updater, service } = setup()
    const answer = updater.holdLook()
    const first = service.check()
    const second = service.check()
    expect(updater.look).toHaveBeenCalledTimes(1)
    answer.resolve(null)
    await Promise.all([first, second])
    expect(service.status.check).toEqual({ kind: 'finished' })

    await service.check()
    expect(updater.look).toHaveBeenCalledTimes(2)
  })
})

describe('UpdateService downloading newer versions by itself', () => {
  it('downloads the version it finds, telling how much has arrived, and waits to restart', async () => {
    const { updater, restart, service, statuses } = setup({ released: '0.8.1' })
    const held = updater.holdDownload()
    await service.check()
    held.progress(41.7)
    held.progress(41.9)
    held.progress(100)
    held.finish()
    await settled()
    // The version is never on offer for a click in between.
    expect(steps(statuses)).toEqual([
      'checking none',
      'finished downloading 0.8.1 0%',
      'finished downloading 0.8.1 41%',
      'finished downloading 0.8.1 100%',
      'finished downloaded 0.8.1',
    ])
    expect(service.status.asked).toBe(false)
    expect(restart).not.toHaveBeenCalled()
  })

  it('has a version that comes out later take the place of the one downloaded', async () => {
    const { updater, service } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    expect(service.status.state).toEqual({ kind: 'downloaded', version: '0.8.1' })

    updater.released = '0.8.10'
    const held = updater.holdDownload()
    await service.check()
    expect(service.status.state).toEqual({
      kind: 'downloading',
      version: '0.8.10',
      percent: 0,
      replacing: true,
    })
    held.finish()
    await settled()
    expect(service.status.state).toEqual({ kind: 'downloaded', version: '0.8.10' })
  })

  it.each([
    ['the same version', '0.8.2'],
    ['an earlier version', '0.8.1'],
    ['no newer version', null],
  ])('keeps the version downloaded when a look finds %s', async (_found, found) => {
    const { updater, service } = setup({ released: '0.8.2' })
    await service.check()
    await settled()
    updater.released = found
    await service.check()
    await settled()
    expect(service.status).toMatchObject({
      state: { kind: 'downloaded', version: '0.8.2' },
      check: { kind: 'finished' },
    })
    expect(updater.download).toHaveBeenCalledTimes(1)
  })

  it('offers the version when downloading it fails, and tries again with the next look', async () => {
    const { updater, service, failures } = setup({ released: '0.8.1' })
    updater.download.mockRejectedValueOnce(new Error('net::ERR_NETWORK_CHANGED'))
    await service.check()
    await settled()
    expect(service.status.state).toEqual({ kind: 'available', version: '0.8.1' })
    expect(failures).toEqual([])

    await service.check()
    await settled()
    expect(service.status.state).toEqual({ kind: 'downloaded', version: '0.8.1' })
  })

  it('offers the later version when it cannot take the place of the one downloaded', async () => {
    const { updater, service, failures } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    updater.released = '0.8.2'
    updater.download.mockRejectedValueOnce(new Error('net::ERR_NETWORK_CHANGED'))
    await service.check()
    await settled()
    expect(service.status.state).toEqual({ kind: 'available', version: '0.8.2' })
    expect(failures).toEqual([])
  })

  it('does not look, nor changes how its latest look went, while a version is downloading', async () => {
    const { updater, service, statuses } = setup({ released: '0.8.1' })
    updater.holdDownload()
    await service.check()
    statuses.length = 0
    await service.check()
    expect(updater.look).toHaveBeenCalledTimes(1)
    expect(statuses).toEqual([])
  })
})

describe('UpdateService leaving it to the user to download', () => {
  it('offers the newest version found, and none once its release is gone', async () => {
    const { updater, service, statuses } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    updater.released = '0.8.2'
    await service.check()
    updater.released = null
    await service.check()
    expect(steps(statuses)).toEqual([
      'checking none',
      'finished available 0.8.1',
      'checking available 0.8.1',
      'finished available 0.8.2',
      'checking available 0.8.2',
      'finished none',
    ])
    expect(updater.download).not.toHaveBeenCalled()
  })

  it('keeps offering the version it knows when a look fails', async () => {
    const { updater, service } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    updater.look.mockRejectedValueOnce(new Error('500 Internal Server Error'))
    await service.check()
    expect(service.status).toMatchObject({
      state: { kind: 'available', version: '0.8.1' },
      check: { kind: 'failed', message: '500 Internal Server Error' },
    })
  })

  it('offers a later version in place of the one downloaded', async () => {
    const { updater, restart, service } = setup({ released: '0.8.1', automatic: false })
    restart.mockImplementation(() => {})
    await service.check()
    await service.install()
    expect(service.status.state).toEqual({ kind: 'downloaded', version: '0.8.1' })
    updater.released = '0.8.2'
    await service.check()
    expect(service.status.state).toEqual({ kind: 'available', version: '0.8.2' })
    expect(updater.download).toHaveBeenCalledTimes(1)
  })
})

describe('UpdateService asked for the update', () => {
  it('restarts into the version downloaded once a look finds none later', async () => {
    const { updater, service, statuses } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    statuses.length = 0
    await service.install()
    expect(steps(statuses)).toEqual([
      'finished downloaded 0.8.1',
      'checking downloaded 0.8.1',
      'finished downloaded 0.8.1',
      'finished restarting 0.8.1',
    ])
    // The button is busy from the click on.
    expect(statuses.map(({ asked }) => asked)).toEqual([true, true, true, false])
    expect(updater.download).toHaveBeenCalledTimes(1)
    expect(updater.restart).toHaveBeenCalledOnce()
  })

  it('downloads the version that came out since it found the one it offers', async () => {
    const { updater, service, statuses } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    statuses.length = 0
    updater.released = '0.8.2'
    await service.install()
    expect(steps(statuses)).toEqual([
      'finished available 0.8.1',
      'checking available 0.8.1',
      'finished available 0.8.2',
      'finished downloading 0.8.2 0%',
      'finished downloaded 0.8.2',
      'finished restarting 0.8.2',
    ])
    expect(updater.download).toHaveBeenCalledTimes(1)
    expect(updater.restart).toHaveBeenCalledOnce()
  })

  it('downloads the version that came out since it downloaded one', async () => {
    const { updater, service, statuses } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    statuses.length = 0
    updater.released = '0.8.2'
    await service.install()
    expect(steps(statuses)).toEqual([
      'finished downloaded 0.8.1',
      'checking downloaded 0.8.1',
      'finished available 0.8.2',
      'finished downloading 0.8.2 0%',
      'finished downloaded 0.8.2',
      'finished restarting 0.8.2',
    ])
    expect(statuses.slice(0, -1).every(({ asked }) => asked)).toBe(true)
    expect(updater.restart).toHaveBeenCalledOnce()
  })

  it.each(['fails', 'finds nothing'] as const)(
    'goes on with the version it knows when the look %s',
    async (outcome) => {
      const { updater, service } = setup({ released: '0.8.1', automatic: false })
      await service.check()
      if (outcome === 'fails') updater.look.mockRejectedValueOnce(new Error('offline'))
      else updater.look.mockResolvedValueOnce(null)
      await service.install()
      expect(service.status.state).toEqual({ kind: 'restarting', version: '0.8.1' })
      expect(updater.download).toHaveBeenCalledTimes(1)
    },
  )

  it('waits for the look no longer than its limit, and heeds no later answer', async () => {
    vi.useFakeTimers()
    const { updater, service } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    const answer = updater.holdLook()
    const held = updater.holdDownload()
    const installing = service.install()
    await vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS - 1)
    expect(updater.download).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(service.status.state).toMatchObject({ kind: 'downloading', version: '0.8.1' })

    answer.resolve('0.8.2')
    await vi.advanceTimersByTimeAsync(0)
    expect(service.status).toMatchObject({
      state: { kind: 'downloading', version: '0.8.1' },
      check: { kind: 'finished' },
    })
    held.finish()
    await installing
    expect(service.status.state).toEqual({ kind: 'restarting', version: '0.8.1' })
  })

  it('waits for the later version that is taking the place of the one downloaded', async () => {
    const { updater, service } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    updater.released = '0.8.2'
    const held = updater.holdDownload()
    await service.check()
    held.progress(40)
    const installing = service.install()
    expect(service.status).toMatchObject({
      state: { kind: 'downloading', version: '0.8.2', percent: 40 },
      asked: true,
    })
    held.finish()
    await installing
    expect(service.status.state).toEqual({ kind: 'restarting', version: '0.8.2' })
    expect(updater.download).toHaveBeenCalledTimes(2)
    expect(updater.restart).toHaveBeenCalledOnce()
  })

  it('says why the download failed, whoever began it, and offers the version again', async () => {
    const { updater, restart, service, failures } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    updater.download.mockRejectedValueOnce(new Error('sha512 checksum mismatch'))
    await service.install()
    expect(service.status).toMatchObject({
      state: { kind: 'available', version: '0.8.1' },
      asked: false,
    })

    await service.setAutomatic(true)
    await settled()
    updater.released = '0.8.2'
    const held = updater.holdDownload()
    await service.check()
    const installing = service.install()
    held.fail(new Error('net::ERR_NETWORK_CHANGED'))
    await installing
    expect(service.status).toMatchObject({
      state: { kind: 'available', version: '0.8.2' },
      asked: false,
    })
    expect(failures).toEqual(['sha512 checksum mismatch', 'net::ERR_NETWORK_CHANGED'])
    expect(restart).not.toHaveBeenCalled()
  })

  it('does all of it once, however often it is asked', async () => {
    const { updater, restart, service } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    await Promise.all([service.install(), service.install()])
    await service.install()
    expect(updater.look).toHaveBeenCalledTimes(2)
    expect(updater.download).toHaveBeenCalledTimes(1)
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('offers to restart again, without downloading again, when the user kept it running', async () => {
    const { updater, restart, service } = setup({ released: '0.8.1' })
    restart.mockImplementation(() => {})
    await service.check()
    await settled()
    await service.install()
    expect(service.status).toMatchObject({
      state: { kind: 'downloaded', version: '0.8.1' },
      asked: false,
    })
    expect(updater.restart).not.toHaveBeenCalled()

    await service.install()
    expect(restart).toHaveBeenCalledTimes(2)
    expect(updater.download).toHaveBeenCalledTimes(1)
  })

  it('restarts into the version that came out while it asked whether to restart', async () => {
    const { updater, restart, service } = setup({ released: '0.8.1' })
    let confirm!: () => void
    restart.mockImplementationOnce((install) => {
      confirm = install
    })
    await service.check()
    await settled()
    await service.install()

    updater.released = '0.8.2'
    const held = updater.holdDownload()
    await service.check()
    confirm()
    expect(updater.restart).not.toHaveBeenCalled()
    held.finish()
    await vi.waitFor(() => expect(updater.restart).toHaveBeenCalledOnce())
    expect(service.status.state).toEqual({ kind: 'restarting', version: '0.8.2' })
  })

  it('says why installing failed, and offers the version again', async () => {
    const { updater, service, failures } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    await service.install()
    updater.fail(new Error('Code signature did not pass validation'))
    expect(service.status.state).toEqual({ kind: 'available', version: '0.8.1' })
    expect(failures).toEqual(['Code signature did not pass validation'])
  })

  it('leaves the errors of looking and downloading to where it began them', async () => {
    const { updater, service, failures } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    updater.fail(new Error('net::ERR_INTERNET_DISCONNECTED'))
    expect(service.status.state).toEqual({ kind: 'available', version: '0.8.1' })
    expect(failures).toEqual([])
  })

  it('does not look while it restarts', async () => {
    const { updater, service } = setup({ released: '0.8.1' })
    await service.check()
    await settled()
    await service.install()
    updater.look.mockClear()
    await service.check()
    expect(updater.look).not.toHaveBeenCalled()
  })
})

describe('UpdateService.setAutomatic', () => {
  it('ends the download it began by itself once turned off, and offers the version', async () => {
    const { updater, automatic, service, failures } = setup({ released: '0.8.1' })
    updater.holdDownload()
    await service.check()
    await service.setAutomatic(false)
    await settled()
    expect(automatic.setOn).toHaveBeenCalledWith(false)
    expect(service.status).toMatchObject({
      state: { kind: 'available', version: '0.8.1' },
      automatic: false,
    })
    expect(failures).toEqual([])
  })

  it('lets the download the user asked for go on once turned off', async () => {
    const { updater, service } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    const held = updater.holdDownload()
    const installing = service.install()
    await vi.waitFor(() => expect(updater.download).toHaveBeenCalled())
    await service.setAutomatic(false)
    held.finish()
    await installing
    expect(service.status.state).toEqual({ kind: 'restarting', version: '0.8.1' })
  })

  it('downloads the version it offers once turned on', async () => {
    const { automatic, service } = setup({ released: '0.8.1', automatic: false })
    await service.check()
    await service.setAutomatic(true)
    await settled()
    expect(automatic.setOn).toHaveBeenCalledWith(true)
    expect(service.status).toMatchObject({
      state: { kind: 'downloaded', version: '0.8.1' },
      automatic: true,
    })
  })

  it('downloads the version again when turned on before turning it off took effect', async () => {
    const { updater, service, failures } = setup({ released: '0.8.1' })
    updater.holdDownload()
    await service.check()
    await Promise.all([service.setAutomatic(false), service.setAutomatic(true)])
    await settled()
    expect(service.status.state).toEqual({ kind: 'downloaded', version: '0.8.1' })
    expect(updater.download).toHaveBeenCalledTimes(2)
    expect(failures).toEqual([])
  })
})

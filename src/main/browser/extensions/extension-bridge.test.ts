import { EventEmitter } from 'node:events'
import type { ServiceWorkerMain, Session } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExtensionMessage } from '../../../shared/extension-apis'
import type { ApiMethods } from './extension-api'
import { runningExtension } from './test-support'

vi.mock('electron', () => ({ app: { on: vi.fn<() => void>() } }))

const { ExtensionBridge } = await import('./extension-bridge')

const extension = runningExtension({ background: { service_worker: 'worker.js' } })

/** What a service worker's calls are answered by, by their channels. */
type Handlers = Map<string, (event: object, ...args: unknown[]) => unknown>

/** A service worker that hears of the events sent to it, unless it is `deaf`. */
class FakeWorker {
  readonly scope = extension.url
  readonly scriptURL = `${extension.url}worker.js`
  readonly heard: string[] = []
  readonly handlers: Handlers = new Map()
  readonly ipc = Object.assign(new EventEmitter(), {
    handle: (channel: string, handler: never) => this.handlers.set(channel, handler),
    removeHandler: (channel: string) => this.handlers.delete(channel),
  })
  readonly end = vi.fn<() => void>()
  deaf = false
  destroyed = false

  readonly startTask = vi.fn<() => { end: () => void }>(() => ({ end: this.end }))
  readonly isDestroyed = () => this.destroyed
  readonly call = (name: string, ...args: unknown[]) =>
    this.handlers.get(ExtensionMessage.call)!({}, name, args)
  readonly send = (_channel: string, name: string, _args: unknown[], token: string) => {
    if (this.deaf) return
    this.heard.push(name)
    setTimeout(() => this.ipc.emit(ExtensionMessage.heard, {}, token), 10)
  }
}

function setup(methods: ApiMethods = {}) {
  const worker = new FakeWorker()
  const start = vi.fn<(scope: string) => Promise<ServiceWorkerMain>>(
    async () => worker as unknown as ServiceWorkerMain,
  )
  const serviceWorkers = Object.assign(new EventEmitter(), {
    startWorkerForScope: start,
    getWorkerFromVersionID: () => worker,
  })
  const session = {
    registerPreloadScript: vi.fn<() => void>(),
    serviceWorkers,
  } as unknown as Session
  const bridge = new ExtensionBridge(session, '/preload.cjs', () => methods)
  bridge.add(extension)
  const tell = (name: string) => bridge.tellWorker(extension, name, [])
  return { bridge, worker, serviceWorkers, start, tell }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('telling a service worker', () => {
  it('starts it for each event, one after the other', async () => {
    const { worker, start, tell } = setup()
    const all = Promise.all(['first', 'second', 'third'].map(tell))
    await vi.advanceTimersByTimeAsync(5)
    expect(worker.heard).toEqual(['first'])
    await vi.advanceTimersByTimeAsync(100)
    await all
    expect(worker.heard).toEqual(['first', 'second', 'third'])
    expect(start.mock.calls).toEqual(Array.from({ length: 3 }, () => [extension.url]))
    expect(worker.end).toHaveBeenCalledTimes(3)
  })

  it('tells it once more when it did not hear, as one that was stopping', async () => {
    const { worker, tell } = setup()
    worker.deaf = true
    void tell('first')
    await vi.advanceTimersByTimeAsync(4_000)
    worker.deaf = false
    await vi.advanceTimersByTimeAsync(2_000)
    expect(worker.heard).toEqual(['first'])
  })

  it('drops what waits for one that hears nothing, and tells it of what comes later', async () => {
    const { worker, tell } = setup()
    worker.deaf = true
    void tell('first')
    void tell('second')
    await vi.advanceTimersByTimeAsync(10_100)
    worker.deaf = false
    void tell('third')
    await vi.advanceTimersByTimeAsync(100)
    expect(worker.heard).toEqual(['third'])
  })

  it('waits for one that is not registered yet, as long as the extension is on', async () => {
    const { bridge, worker, start, tell } = setup()
    start.mockRejectedValueOnce(new Error('No registration'))
    void tell('first')
    await vi.advanceTimersByTimeAsync(150)
    expect(worker.heard).toEqual(['first'])
    start.mockRejectedValue(new Error('No registration'))
    void tell('second')
    bridge.remove(extension.id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(worker.heard).toEqual(['first'])
  })
})

describe('answering a service worker', () => {
  it('keeps it running until it is answered, as it would stop after half a minute', async () => {
    const { promise: opened, resolve: open } = Promise.withResolvers<void>()
    const { worker, serviceWorkers } = setup({ 'runtime.openOptionsPage': () => opened })
    serviceWorkers.emit('running-status-changed', { versionId: 1, runningStatus: 'starting' })
    const answer = worker.call('runtime.openOptionsPage')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(worker.startTask).toHaveBeenCalledTimes(1)
    expect(worker.end).not.toHaveBeenCalled()
    open()
    expect(await answer).toEqual({ ok: true, value: undefined })
    expect(worker.end).toHaveBeenCalledTimes(1)
    // One that is gone, as its extension was turned off meanwhile, has nothing left to end.
    worker.destroyed = true
    await worker.call('runtime.openOptionsPage')
    expect(worker.end).toHaveBeenCalledTimes(1)
  })
})

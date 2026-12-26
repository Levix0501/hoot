import { EventEmitter } from 'node:events'
import type { ServiceWorkerMain, Session } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExtensionMessage } from '../../../shared/extension-apis'
import { runningExtension } from './test-support'

vi.mock('electron', () => ({ app: { on: vi.fn<() => void>() } }))

const { ExtensionBridge } = await import('./extension-bridge')

const extension = runningExtension({ background: { service_worker: 'worker.js' } })

/** A service worker that hears of the events sent to it, unless it is `deaf`. */
class FakeWorker {
  readonly heard: string[] = []
  readonly ipc = new EventEmitter()
  readonly end = vi.fn<() => void>()
  deaf = false

  readonly startTask = () => ({ end: this.end })
  readonly isDestroyed = () => false
  readonly send = (_channel: string, name: string, _args: unknown[], token: string) => {
    if (this.deaf) return
    this.heard.push(name)
    setTimeout(() => this.ipc.emit(ExtensionMessage.heard, {}, token), 10)
  }
}

function setup() {
  const worker = new FakeWorker()
  const start = vi.fn<(scope: string) => Promise<ServiceWorkerMain>>(
    async () => worker as unknown as ServiceWorkerMain,
  )
  const session = {
    registerPreloadScript: vi.fn<() => void>(),
    serviceWorkers: Object.assign(new EventEmitter(), { startWorkerForScope: start }),
  } as unknown as Session
  const bridge = new ExtensionBridge(session, '/preload.cjs', () => ({}))
  bridge.add(extension)
  const tell = (name: string) => bridge.tellWorker(extension, name, [])
  return { bridge, worker, start, tell }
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

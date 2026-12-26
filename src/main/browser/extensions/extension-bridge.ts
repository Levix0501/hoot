import { randomUUID } from 'node:crypto'
import { app, type ServiceWorkerMain, type Session, type WebContents } from 'electron'
import {
  ExtensionMessage,
  hasNamespace,
  namespaceOf,
  type ApiReply,
} from '../../../shared/extension-apis'
import type { ApiCaller, ApiMethods, RunningExtension } from './extension-api'

/** How long the service worker of an extension has to start and hear of an event. */
const HEAR_TIMEOUT_MS = 5_000

/**
 * How long it is before a service worker that could not be started yet is
 * started again: short, as an extension should hear that it was installed
 * while it still starts, as in Chrome. Some do then what they do only once,
 * such as putting their scripts in the tabs open already.
 */
const START_RETRY_MS = 10

/** An event on its way to an extension's service worker. */
type Event = [name: string, args: unknown[]]

/**
 * What the extensions that are on reach the main process through, and it
 * them, for what Hoot adds to `chrome` (see `EXTENSION_NAMESPACES`): a
 * preload script puts it in their pages and service workers.
 *
 * It answers only pages at an address of an extension that is on, and
 * service workers of one, and only what its permissions give it. A service
 * worker stops while there is nothing to do: it is started again to hear of
 * the events it listened to, one after the other.
 */
export class ExtensionBridge {
  private readonly extensions = new Map<string, RunningExtension>()
  /** The service workers that run, by the ids of their versions: only as long as one is kept here is it answered. */
  private readonly workers = new Map<number, ServiceWorkerMain>()
  /** The extensions whose service workers listen to an event, by its name. */
  private readonly workersListening = new Map<string, Set<string>>()
  private readonly pagesListening = new Map<string, Set<WebContents>>()
  /** The events each extension's service worker is still to hear, while there are any. */
  private readonly waiting = new Map<string, Event[]>()
  /** What waits for the blocking rules of an extension, by its id. */
  private readonly rulesWaiting = new Map<string, () => void>()

  constructor(
    private readonly session: Session,
    preload: string,
    /** Answers the methods. */
    private readonly methods: () => ApiMethods,
  ) {
    for (const type of ['frame', 'service-worker'] as const) {
      session.registerPreloadScript({
        type,
        filePath: preload,
        matches: ['chrome-extension://*/*'],
      })
    }
    app.on('web-contents-created', (_event, contents) => {
      if (contents.session === session) this.answerPage(contents)
    })
    session.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
      if (runningStatus === 'stopped') this.workers.delete(versionId)
      else if (!this.workers.has(versionId)) this.answerWorker(versionId)
    })
  }

  /** The extension of an address, when it is on. */
  extensionAt(url: string): RunningExtension | undefined {
    return this.extensions.get(/^chrome-extension:\/\/([a-p]{32})\//.exec(url)?.[1] ?? '')
  }

  has(id: string): boolean {
    return this.extensions.has(id)
  }

  all(): RunningExtension[] {
    return [...this.extensions.values()]
  }

  /** Answers an extension from now on, as it is about to run. */
  add(extension: RunningExtension): void {
    this.extensions.set(extension.id, extension)
  }

  /** Forgets an extension, which no longer runs. */
  remove(id: string): void {
    this.extensions.delete(id)
    this.waiting.delete(id)
    for (const listening of this.workersListening.values()) listening.delete(id)
  }

  private answerPage(contents: WebContents): void {
    const caller = (frame: Electron.WebFrameMain | null): ApiCaller | null => {
      const url = frame?.url ?? ''
      const extension = this.extensionAt(url)
      return extension === undefined ? null : { extension, url, page: contents }
    }
    contents.ipc.handle(ExtensionMessage.call, (event, name: unknown, args: unknown) =>
      this.answer(caller(event.senderFrame), name, args),
    )
    contents.ipc.handle(ExtensionMessage.listen, (event, name: unknown, listening: unknown) => {
      if (typeof name !== 'string' || !mayUse(caller(event.senderFrame), name)) return
      const pages = this.pagesListening.get(name) ?? new Set()
      this.pagesListening.set(name, pages)
      if (listening === true) pages.add(contents)
      else pages.delete(contents)
    })
    // Its rules are its service worker's to tell of.
    contents.ipc.handle(ExtensionMessage.rulesReady, () => undefined)
    contents.once('destroyed', () => {
      for (const pages of this.pagesListening.values()) pages.delete(contents)
    })
  }

  private answerWorker(versionId: number): void {
    const worker = this.session.serviceWorkers.getWorkerFromVersionID(versionId)
    const extension = this.extensionAt(worker?.scope ?? '')
    if (worker === undefined || extension === undefined) return
    const { id } = extension
    this.workers.set(versionId, worker)
    const caller: ApiCaller = { extension, url: worker.scriptURL, page: null }
    // The same one may start again, with what answered it before.
    for (const channel of Object.values(ExtensionMessage)) worker.ipc.removeHandler(channel)
    worker.ipc.handle(ExtensionMessage.call, async (_event, name: unknown, args: unknown) => {
      // It runs until it is answered, as in Chrome: else it stops after half a minute.
      const task = worker.startTask()
      try {
        return await this.answer(caller, name, args)
      } finally {
        if (!worker.isDestroyed()) task.end()
      }
    })
    worker.ipc.handle(ExtensionMessage.listen, (_event, name: unknown, listening: unknown) => {
      if (typeof name !== 'string' || !mayUse(caller, name)) return
      const ids = this.workersListening.get(name) ?? new Set()
      this.workersListening.set(name, ids)
      if (listening === true) ids.add(id)
      else ids.delete(id)
    })
    worker.ipc.handle(ExtensionMessage.rulesReady, () => this.rulesWaiting.get(id)?.())
  }

  private async answer(caller: ApiCaller | null, name: unknown, args: unknown): Promise<ApiReply> {
    try {
      const method = typeof name === 'string' ? this.methods()[name] : undefined
      if (method === undefined || !mayUse(caller, String(name))) {
        throw new Error(`chrome.${String(name)} is not available.`)
      }
      return { ok: true, value: await method(caller, Array.isArray(args) ? args : []) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Tells extensions of an event (see `TellEvent`). */
  tell(name: string, args: (extension: RunningExtension) => unknown[] | null, only?: string): void {
    for (const page of this.pagesListening.get(name) ?? []) {
      const extension = this.extensionAt(page.getURL())
      if (extension === undefined || (only ?? extension.id) !== extension.id) continue
      const told = args(extension)
      if (told !== null) page.send(ExtensionMessage.event, name, told, null)
    }
    for (const id of this.workersListening.get(name) ?? []) {
      const extension = this.extensions.get(id)
      if (extension === undefined || (only ?? id) !== id) continue
      const told = args(extension)
      if (told !== null) void this.tellWorker(extension, name, told)
    }
  }

  /**
   * Tells an extension's service worker of an event, after those it is still
   * to hear: when it cannot be told, all that wait are dropped.
   */
  async tellWorker(extension: RunningExtension, name: string, args: unknown[]): Promise<void> {
    const { id } = extension
    const waiting = this.waiting.get(id)
    if (waiting !== undefined) {
      waiting.push([name, args])
      return
    }
    const events: Event[] = [[name, args]]
    this.waiting.set(id, events)
    try {
      for (let event = events.shift(); event !== undefined; event = events.shift()) {
        // Once more, as the service worker may have been stopping.
        const [told, given] = event
        if (!(await this.reaches(extension, told, given))) {
          if (!(await this.reaches(extension, told, given))) break
        }
      }
    } finally {
      if (this.waiting.get(id) === events) this.waiting.delete(id)
    }
  }

  /** Whether an extension's service worker, started for it, got an event. */
  private async reaches(
    extension: RunningExtension,
    name: string,
    args: unknown[],
  ): Promise<boolean> {
    const worker = await this.workerOf(extension)
    if (worker === null) return false
    const task = worker.startTask()
    const token = randomUUID()
    try {
      return await new Promise((resolve) => {
        const finish = (reached: boolean) => {
          clearTimeout(timer)
          worker.ipc.off(ExtensionMessage.heard, hear)
          resolve(reached)
        }
        const hear = (_event: unknown, heard: unknown) => {
          if (heard === token) finish(true)
        }
        const timer = setTimeout(() => finish(false), HEAR_TIMEOUT_MS)
        worker.ipc.on(ExtensionMessage.heard, hear)
        worker.send(ExtensionMessage.event, name, args, token)
      })
    } finally {
      if (!worker.isDestroyed()) task.end()
    }
  }

  /** The service worker of an extension, started if it does not run; `null` when it cannot be. */
  async workerOf({ id, url }: RunningExtension): Promise<ServiceWorkerMain | null> {
    // One just turned on is registered only a moment later.
    const until = Date.now() + HEAR_TIMEOUT_MS
    while (this.extensions.has(id) && Date.now() < until) {
      try {
        return await this.session.serviceWorkers.startWorkerForScope(url)
      } catch {
        await new Promise((resolve) => setTimeout(resolve, START_RETRY_MS))
      }
    }
    return null
  }

  /** Settles once the blocking rules of an extension, which is about to run, are in effect. */
  rulesReady(id: string): Promise<void> {
    return new Promise((resolve) => {
      this.rulesWaiting.set(id, () => {
        this.rulesWaiting.delete(id)
        resolve()
      })
    })
  }
}

/** Whether an extension's permissions give it a method or an event. */
function mayUse(caller: ApiCaller | null, name: string): caller is ApiCaller {
  const namespace = namespaceOf(name)
  return (
    caller !== null &&
    namespace !== undefined &&
    hasNamespace(namespace, caller.extension.manifest.permissions)
  )
}

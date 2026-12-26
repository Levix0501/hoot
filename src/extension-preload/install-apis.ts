import type { ApiReply, ExtensionNamespace } from '../shared/extension-apis'

/** How what is added to `chrome` reaches the main process, from the extension's own world. */
export interface ApiBridge {
  /** Has the main process answer a method, by its name under `chrome`. */
  call(name: string, args: unknown[]): Promise<ApiReply>
  /** Tells the main process whether anything listens to an event any more. */
  listen(name: string, listening: boolean): void
  /** Sets what the events go to. */
  onEvent(hear: (name: string, args: unknown[]) => void): void
  /** Tells the main process that the extension's blocking rules are in effect. */
  rulesReady(): void
}

type Listener = (...args: unknown[]) => void

/** An object of `chrome`, by the names of its members. */
interface ChromeObject {
  [name: string]: unknown
}

/** An event of Chromium's own. */
interface NativeEvent {
  addListener(listener: Listener): void
  removeListener(listener: Listener): void
}

/** What is used of the `chrome` object that Electron gives an extension. */
interface Chrome extends ChromeObject {
  runtime: ChromeObject & {
    getManifest(): {
      permissions?: string[]
      declarative_net_request?: { rule_resources?: Array<{ id: string; enabled: boolean }> }
    }
  }
  declarativeNetRequest?: {
    getDynamicRules(): Promise<unknown>
    updateEnabledRulesets(options: { enableRulesetIds: string[] }): Promise<void>
  }
}

/**
 * Adds what Electron lacks of `chrome` in a page or the service worker of an
 * extension: the parts its permissions give it, whose methods and events go
 * to the main process, and come from it, through `bridge`. It runs in the
 * extension's own world, where Electron takes it as text: it can use nothing
 * of this file but its arguments.
 */
export function installApis(namespaces: readonly ExtensionNamespace[], bridge: ApiBridge): void {
  const scope = globalThis as unknown as { chrome?: Chrome; browser?: ChromeObject }
  const { chrome } = scope
  // A page that the extension has in a sandbox has none of its `chrome`.
  if (chrome?.runtime?.getManifest === undefined) return
  const manifest = chrome.runtime.getManifest()
  const permissions = manifest.permissions ?? []
  const rulesets = (manifest.declarative_net_request?.rule_resources ?? [])
    .filter(({ enabled }) => enabled)
    .map(({ id }) => id)
  const listeners = new Map<string, Set<Listener>>()

  bridge.onEvent((name, args) => {
    // Chrome turns on the blocking rules an extension comes with as it installs it.
    if (name === 'runtime.onInstalled' && rulesets.length > 0) {
      chrome.declarativeNetRequest
        ?.updateEnabledRulesets({ enableRulesetIds: rulesets })
        .catch((error: unknown) => console.error(error))
    }
    for (const listener of Array.from(listeners.get(name) ?? [])) {
      try {
        listener(...args)
      } catch (error) {
        reportError(error)
      }
    }
  })

  const event = (name: string, native?: NativeEvent) => {
    const own = new Set<Listener>()
    listeners.set(name, own)
    return {
      addListener(listener: Listener) {
        native?.addListener(listener)
        if (own.size === 0) bridge.listen(name, true)
        own.add(listener)
      },
      removeListener(listener: Listener) {
        native?.removeListener(listener)
        if (own.delete(listener) && own.size === 0) bridge.listen(name, false)
      },
      hasListener: (listener: Listener) => own.has(listener),
      hasListeners: () => own.size > 0,
    }
  }

  /** An argument as it can be sent: images as their pixels, and nothing of functions. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const plain = (value: unknown): unknown => {
    if (typeof ImageData !== 'undefined' && value instanceof ImageData) {
      return { width: value.width, height: value.height, data: new Uint8Array(value.data) }
    }
    if (Array.isArray(value)) return value.map(plain)
    if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, member]) => typeof member !== 'function' && member !== undefined)
        .map(([key, member]) => [key, plain(member)]),
    )
  }

  /** Calls back once `answer` settles, with why it failed as `runtime.lastError`, as Chrome does. */
  const callBack = (callback: Listener, answer: Promise<unknown>) => {
    void answer.then(
      (value) => callback(value),
      (error: unknown) => {
        const { runtime } = chrome
        const before = Object.getOwnPropertyDescriptor(runtime, 'lastError')
        const message = error instanceof Error ? error.message : String(error)
        Object.defineProperty(runtime, 'lastError', { configurable: true, value: { message } })
        try {
          callback()
        } finally {
          if (before === undefined) delete runtime.lastError
          else Object.defineProperty(runtime, 'lastError', before)
        }
      },
    )
  }

  const method =
    (name: string, answer: (args: unknown[]) => Promise<unknown>) =>
    (...given: unknown[]) => {
      const last = given.at(-1)
      const callback = typeof last === 'function' ? (given.pop() as Listener) : null
      const args = given.map(plain)
      // It gives the item's id at once.
      if (name === 'contextMenus.create') {
        const item = (args[0] ??= {}) as { id?: unknown }
        item.id ??= crypto.randomUUID()
        const created = answer(args)
        if (callback !== null) callBack(callback, created)
        else created.catch((error: unknown) => console.error(error))
        return item.id
      }
      if (callback === null) return answer(args)
      callBack(callback, answer(args))
      return undefined
    }

  const define = (target: ChromeObject, name: string, value: unknown) => {
    Object.defineProperty(target, name, {
      value,
      configurable: true,
      enumerable: true,
      writable: true,
    })
  }

  // Chromium gives extensions the same as `browser` too, which some read first.
  const roots = [chrome, scope.browser].filter((root) => root !== undefined)
  for (const namespace of namespaces) {
    const { path, answers = {}, refuses = {}, constants = {} } = namespace
    if (
      namespace.permissions !== undefined &&
      !namespace.permissions.some((permission) => permissions.includes(permission))
    ) {
      continue
    }
    const members: ChromeObject = { ...constants }
    for (const name of namespace.methods ?? []) {
      members[name] = method(`${path}.${name}`, async (args) => {
        const reply = await bridge.call(`${path}.${name}`, args)
        if (!reply.ok) throw new Error(reply.message)
        return reply.value
      })
    }
    for (const [name, value] of Object.entries(answers)) {
      members[name] = method(`${path}.${name}`, async () => value)
    }
    for (const [name, reason] of Object.entries(refuses)) {
      members[name] = method(`${path}.${name}`, async () => {
        throw new Error(reason)
      })
    }
    const targets = roots.map((root) => {
      let target = root as ChromeObject
      for (const key of path.split('.')) {
        if (target[key] === undefined) define(target, key, {})
        target = target[key] as ChromeObject
      }
      return target
    })
    for (const name of namespace.events ?? []) {
      // What changes in the other areas Chromium tells of itself.
      const native = path === 'storage' ? (targets[0]![name] as NativeEvent) : undefined
      members[name] = event(`${path}.${name}`, native)
    }
    for (const target of targets) {
      for (const [name, value] of Object.entries(members)) define(target, name, value)
    }
  }

  // This is answered once the rules are in effect, as what it reads is read after them.
  if (!('document' in globalThis)) {
    void chrome.declarativeNetRequest?.getDynamicRules().then(
      () => bridge.rulesReady(),
      () => undefined,
    )
  }
}

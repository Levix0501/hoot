import { randomUUID } from 'node:crypto'
import { Notification, nativeImage } from 'electron'
import { z } from 'zod'
import { method, type ApiMethods, type RunningExtension, type TellEvent } from './extension-api'
import { extensionFile } from './manifest'

const options = z.object({
  title: z.string().nullish(),
  message: z.string().nullish(),
  contextMessage: z.string().nullish(),
  silent: z.boolean().nullish(),
})

/** `chrome.notifications`: the system's notifications, with the extension's icon and name. */
export class ExtensionNotifications {
  /** Those that show, by their extensions and the ids these gave them. */
  private readonly shown = new Map<string, Map<string, Notification>>()

  constructor(private readonly tell: TellEvent) {}

  private show(
    { id, folder, manifest }: RunningExtension,
    name: string,
    { title, message, contextMessage, silent }: z.output<typeof options>,
  ): string {
    const own = this.shown.get(id) ?? new Map<string, Notification>()
    this.shown.set(id, own)
    const before = own.get(name)
    own.delete(name)
    before?.close()
    const icon = manifest.icon === null ? null : extensionFile(folder, manifest.icon)
    const notification = new Notification({
      title: title ?? manifest.name,
      subtitle: manifest.name,
      body: [message, contextMessage].filter(Boolean).join('\n'),
      silent: silent ?? false,
      ...(icon !== null && { icon: nativeImage.createFromPath(icon) }),
    })
    notification.on('click', () => this.tell('notifications.onClicked', () => [name], id))
    notification.on('close', () => {
      if (own.get(name) !== notification) return
      own.delete(name)
      this.tell('notifications.onClosed', () => [name, true], id)
    })
    own.set(name, notification)
    notification.show()
    return name
  }

  /** An extension was turned off: its notifications go. */
  remove(id: string): void {
    const own = [...(this.shown.get(id)?.values() ?? [])]
    this.shown.delete(id)
    for (const notification of own) notification.close()
  }

  readonly methods: ApiMethods = {
    // With an id, or without it.
    'notifications.create': (caller, args) => {
      const [name, details] = typeof args[0] === 'string' ? args : ['', args[0]]
      return this.create(caller, [name || randomUUID(), details])
    },
    'notifications.update': method([z.string(), options], ({ extension }, [name, details]) => {
      if (this.shown.get(extension.id)?.has(name) !== true) return false
      this.show(extension, name, details)
      return true
    }),
    'notifications.clear': method([z.string()], ({ extension }, [name]) => {
      const notification = this.shown.get(extension.id)?.get(name)
      notification?.close()
      return notification !== undefined
    }),
    'notifications.getAll': ({ extension }) =>
      Object.fromEntries([...(this.shown.get(extension.id)?.keys() ?? [])].map((id) => [id, true])),
  }

  private readonly create = method([z.string(), options], ({ extension }, [name, details]) =>
    this.show(extension, name, details),
  )
}

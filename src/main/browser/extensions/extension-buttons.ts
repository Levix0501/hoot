import { nativeImage, type WebContents } from 'electron'
import { z } from 'zod'
import type { ButtonLook, ExtensionButton } from '../../../shared/browser-extensions'
import {
  method,
  type ApiCaller,
  type ApiMethods,
  type RunningExtension,
  type TellEvent,
} from './extension-api'
import type { ExtensionData } from './extension-data'
import type { ExtensionTabs } from './extension-tabs'
import { bestSize, extensionPage, iconIn } from './manifest'

/** What an extension sets of its button: how it looks, and the page that opens from it. */
interface ButtonState extends ButtonLook {
  /** Empty for none: the extension is told of the press instead. */
  popup: string
}

/** An extension's button: as it is on every tab, and what is different on some, by their ids. */
interface Button {
  extension: RunningExtension
  all: ButtonState
  tabs: Map<number, Partial<ButtonState>>
}

/** What the window shows of a button. */
function lookOf(state: Partial<ButtonState>): Partial<ButtonLook> {
  const look = { ...state }
  delete look.popup
  return look
}

const tab = z.number().nullish()

const ofTab = z.object({ tabId: tab }).nullish()

const color = z.union([z.string(), z.array(z.number()).min(3).max(4)])

/** A color as CSS has it; extensions may give red, green, blue and alpha instead, each to 255. */
export function cssColor(value: z.output<typeof color>): string {
  if (typeof value === 'string') return value
  const [red, green, blue, alpha = 255] = value
  return `rgb(${red} ${green} ${blue} / ${Math.round((alpha / 255) * 100)}%)`
}

/** An image's pixels, each its red, green, blue and alpha, as an `ImageData` has them. */
const pixels = z
  .object({
    width: z.number().int().min(1).max(512),
    height: z.number().int().min(1).max(512),
    data: z.instanceof(Uint8Array),
  })
  .refine(({ width, height, data }) => data.length === width * height * 4)

const newIcon = z.object({
  tabId: tab,
  path: z.union([z.string(), z.record(z.string(), z.string())]).nullish(),
  imageData: z.union([pixels, z.record(z.string(), pixels)]).nullish(),
})

/**
 * The file of the extension that calls which it names by an address, as it
 * is from its page or service worker; `null` for none.
 */
export function ownFile(
  { extension, url }: Pick<ApiCaller, 'extension' | 'url'>,
  file: string | undefined,
): string | null {
  const address = file === undefined ? null : URL.parse(file, url)
  if (address === null || !address.href.startsWith(extension.url)) return null
  return decodeURIComponent(address.pathname)
}

/** Pixels as a data URL. */
function imageOf({ width, height, data }: z.output<typeof pixels>): string {
  // Chromium has blue first.
  const bitmap = Buffer.from(data)
  for (let at = 0; at < bitmap.length; at += 4) {
    bitmap[at] = data[at + 2]!
    bitmap[at + 2] = data[at]!
  }
  return nativeImage.createFromBitmap(bitmap, { width, height }).toDataURL()
}

/**
 * The buttons that extensions have in the toolbars of the browser tabs, which
 * they change through `chrome.action`: on every tab, or on one, which has the
 * button as it is on every tab again once it goes to another page, as in
 * Chrome.
 */
export class ExtensionButtons {
  private readonly buttons = new Map<string, Button>()

  constructor(
    private readonly tabs: ExtensionTabs,
    private readonly data: ExtensionData,
    private readonly tell: TellEvent,
    /** A button looks different now. */
    private readonly changed: () => void,
  ) {
    tabs.watch((page) => {
      const { id } = page
      page.on('did-navigate', () => this.forgetTab(id))
      page.once('destroyed', () => this.forgetTab(id))
    })
  }

  private forgetTab(id: number): void {
    const forgotten = [...this.buttons.values()].filter((button) => button.tabs.delete(id))
    if (forgotten.length > 0) this.changed()
  }

  /** An extension was turned on: it has a button if its manifest says so. */
  async add(extension: RunningExtension): Promise<void> {
    const { action, name, icon } = extension.manifest
    if (action === null) return
    this.buttons.set(extension.id, {
      extension,
      all: {
        icon: await iconIn(extension.folder, icon),
        title: action.title ?? name,
        popup: action.popup ?? '',
        badge: '',
        badgeColor: null,
        badgeTextColor: null,
        enabled: true,
        ...this.data.get(extension.id, 'button'),
      },
      tabs: new Map(),
    })
  }

  remove(id: string): void {
    this.buttons.delete(id)
  }

  /** The buttons as the window shows them, by the names of their extensions. */
  list(): ExtensionButton[] {
    return [...this.buttons.values()]
      .map(({ extension, all, tabs }) => ({
        id: extension.id,
        name: extension.manifest.name,
        ...(lookOf(all) as ButtonLook),
        tabs: Object.fromEntries([...tabs].map(([id, state]) => [id, lookOf(state)])),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name))
  }

  /**
   * The user pressed an extension's button in the toolbar of the tab with
   * `page`: gives the address of the page that opens from it, or tells the
   * extension of the press when it has none.
   */
  press(id: string, page: WebContents): string | null {
    const button = this.buttons.get(id)
    if (button === undefined) return null
    this.tabs.use(page)
    const { popup, enabled } = { ...button.all, ...button.tabs.get(page.id) }
    if (!enabled) return null
    if (popup !== '') return extensionPage(id, popup)
    this.tell('action.onClicked', ({ manifest }) => [this.tabs.info(page, manifest)], id)
    return null
  }

  /** The button of the extension that calls. */
  private of({ extension }: ApiCaller): Button {
    const button = this.buttons.get(extension.id)
    if (button === undefined) throw new Error('This extension has no button.')
    return button
  }

  private set(caller: ApiCaller, id: number | null | undefined, state: Partial<ButtonState>): void {
    const button = this.of(caller)
    if (id == null) {
      Object.assign(button.all, state)
      const { popup, enabled } = state
      // As in Chrome, this lasts, and an extension may set it only as it is installed.
      if (popup !== undefined || enabled !== undefined) {
        this.data.set(caller.extension.id, {
          button: {
            ...this.data.get(caller.extension.id, 'button'),
            ...(popup !== undefined && { popup }),
            ...(enabled !== undefined && { enabled }),
          },
        })
      }
    }
    // One for a tab that closed meanwhile is of no use any more.
    else if (this.tabs.has(id)) button.tabs.set(id, { ...button.tabs.get(id), ...state })
    this.changed()
  }

  private get(caller: ApiCaller, id: number | null | undefined): ButtonState {
    const button = this.of(caller)
    return { ...button.all, ...(id == null ? {} : button.tabs.get(id)) }
  }

  readonly methods: ApiMethods = {
    'action.setTitle': method(
      [z.object({ title: z.string(), tabId: tab })],
      (caller, [{ title, tabId }]) => this.set(caller, tabId, { title }),
    ),
    'action.getTitle': method([ofTab], (caller, [of]) => this.get(caller, of?.tabId).title),
    'action.setIcon': method([newIcon], async (caller, [{ tabId, path, imageData }]) => {
      if (imageData != null) {
        const image =
          pixels.safeParse(imageData).data ??
          bestSize(imageData as Record<string, z.output<typeof pixels>>)
        if (image !== undefined) this.set(caller, tabId, { icon: imageOf(image) })
        return
      }
      const file = typeof path === 'string' ? path : bestSize(path ?? {})
      const icon = await iconIn(caller.extension.folder, ownFile(caller, file))
      if (icon === null) throw new Error('The icon could not be read.')
      this.set(caller, tabId, { icon })
    }),
    'action.setPopup': method(
      [z.object({ popup: z.string(), tabId: tab })],
      (caller, [{ popup, tabId }]) => this.set(caller, tabId, { popup }),
    ),
    'action.getPopup': method(
      [ofTab],
      (caller, [of]) => extensionPage(caller.extension.id, this.get(caller, of?.tabId).popup) ?? '',
    ),
    'action.setBadgeText': method(
      [z.object({ text: z.string().nullish(), tabId: tab })],
      (caller, [{ text, tabId }]) => this.set(caller, tabId, { badge: text ?? '' }),
    ),
    'action.getBadgeText': method([ofTab], (caller, [of]) => this.get(caller, of?.tabId).badge),
    'action.setBadgeBackgroundColor': method(
      [z.object({ color, tabId: tab })],
      (caller, [details]) =>
        this.set(caller, details.tabId, { badgeColor: cssColor(details.color) }),
    ),
    'action.getBadgeBackgroundColor': method(
      [ofTab],
      (caller, [of]) => this.get(caller, of?.tabId).badgeColor ?? '#000000',
    ),
    'action.setBadgeTextColor': method([z.object({ color, tabId: tab })], (caller, [details]) =>
      this.set(caller, details.tabId, { badgeTextColor: cssColor(details.color) }),
    ),
    'action.getBadgeTextColor': method(
      [ofTab],
      (caller, [of]) => this.get(caller, of?.tabId).badgeTextColor ?? '#ffffff',
    ),
    'action.enable': method([tab], (caller, [id]) => this.set(caller, id, { enabled: true })),
    'action.disable': method([tab], (caller, [id]) => this.set(caller, id, { enabled: false })),
    'action.isEnabled': method([tab], (caller, [id]) => this.get(caller, id).enabled),
  }
}

/** An extension that browser tabs can run: one that comes with Hoot, that the user has in Google Chrome, or that is on already. */
export interface BrowserExtension {
  id: string
  name: string
  /** Whether it comes with Hoot. */
  own: boolean
  /** Its icon as a data URL; `null` when it has none to show. */
  icon: string | null
  /** Whether browser tabs run it. */
  on: boolean
}

/** One of the user's agents, as an extension that comes with Hoot has them pick one. */
export interface ExtensionAgent {
  id: string
  name: string
  /** The harness it runs in, such as `Claude Code`. */
  harness: string
  /** Whether it is the one new sessions start with. */
  isDefault: boolean
}

/** What the button of an extension looks like. */
export interface ButtonLook {
  /** Its icon as a data URL; `null` when it has none to show. */
  icon: string | null
  title: string
  /** The few letters over its icon; empty for none. */
  badge: string
  /** The colors of the badge, in CSS; `null` for Hoot's own. */
  badgeColor: string | null
  badgeTextColor: string | null
  enabled: boolean
}

/** The button of an extension that is on, in the toolbar of every browser tab. */
export interface ExtensionButton extends ButtonLook {
  id: string
  name: string
  /** What is different of it on some tabs, by the ids of their pages' web contents. */
  tabs: Readonly<Record<number, Partial<ButtonLook>>>
}

/** An extension was turned on or off, or why it could not be. */
export type TurnExtensionResult = { ok: true } | { ok: false; message: string }

/** What the page of an extension's open popup asks of the window: the size its content takes, or to close. */
export type PopupRequest = ({ kind: 'resize' } & PopupSize) | { kind: 'close' }

/** What an extension does with a browser tab, through `chrome.tabs`. */
export type BrowserTabCommand = 'show' | 'close'

/** The size of an extension's popup, in CSS pixels. */
export interface PopupSize {
  width: number
  height: number
}

/** The size a popup shows at whose content takes `width` and `height`: within Chrome's limits. */
export function popupSize({ width, height }: PopupSize): PopupSize {
  return {
    width: Math.min(Math.max(width, 25), 800),
    height: Math.min(Math.max(height, 25), 600),
  }
}

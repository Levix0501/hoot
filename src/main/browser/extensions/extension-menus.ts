import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import { z } from 'zod'
import { method, type ApiMethods, type RunningExtension, type TellEvent } from './extension-api'
import type { ExtensionData } from './extension-data'
import type { ExtensionTabs } from './extension-tabs'
import { matchesUrl } from './match-pattern'

/** The most items an extension may have. */
const MAX_ITEMS = 500

const itemId = z.union([z.string(), z.number()])

const itemChanges = z.object({
  title: z.string().nullish(),
  type: z.enum(['normal', 'checkbox', 'radio', 'separator']).nullish(),
  contexts: z.array(z.string()).nullish(),
  parentId: itemId.nullish(),
  checked: z.boolean().nullish(),
  enabled: z.boolean().nullish(),
  visible: z.boolean().nullish(),
  documentUrlPatterns: z.array(z.string()).nullish(),
  targetUrlPatterns: z.array(z.string()).nullish(),
})

const newItem = itemChanges.extend({ id: itemId })

/** An item an extension added to the pages' menu, as it gave it. */
export type MenuItem = z.output<typeof newItem>

type ItemId = MenuItem['id']

/** The items with a new one, whose id must be free and whose parent there. */
export function withItem(items: readonly MenuItem[], item: MenuItem): MenuItem[] {
  if (items.some(({ id }) => id === item.id)) {
    throw new Error(`Cannot create item with duplicate id ${item.id}`)
  }
  if (item.parentId != null && !items.some(({ id }) => id === item.parentId)) {
    throw new Error(`Cannot find menu item with id ${item.parentId}`)
  }
  if (items.length === MAX_ITEMS) throw new Error('There are too many menu items.')
  return [...items, item]
}

/** The items with what `changes` has for one of them. */
export function withChanges(
  items: readonly MenuItem[],
  id: ItemId,
  changes: z.output<typeof itemChanges>,
): MenuItem[] {
  if (!items.some((item) => item.id === id)) throw new Error(`Cannot find menu item with id ${id}`)
  const given = Object.fromEntries(Object.entries(changes).filter(([, value]) => value != null))
  // Neither under one that is not there, nor under itself.
  let above = given.parentId as ItemId | undefined
  while (above !== undefined) {
    const parent = items.find((item) => item.id === above)
    if (parent === undefined || parent.id === id) {
      throw new Error(`Cannot find menu item with id ${above}`)
    }
    above = parent.parentId ?? undefined
  }
  return items.map((item) => (item.id === id ? { ...item, ...given } : item))
}

/** The items without one of them and those under it. */
export function withoutItem(items: readonly MenuItem[], id: ItemId): MenuItem[] {
  return items
    .filter((item) => item.parentId === id)
    .reduce(
      (left, child) => withoutItem(left, child.id),
      items.filter((item) => item.id !== id),
    )
}

/** The items once the user picked one: a checkbox is turned over, and of radio items this one is on. */
export function withPicked(items: readonly MenuItem[], picked: MenuItem): MenuItem[] {
  return items.map((item) => {
    if (picked.type === 'checkbox' && item.id === picked.id) {
      return { ...item, checked: !item.checked }
    }
    if (picked.type === 'radio' && item.type === 'radio' && item.parentId === picked.parentId) {
      return { ...item, checked: item.id === picked.id }
    }
    return item
  })
}

/** What of a page's menu decides which items it has. */
export type MenuTarget = Pick<
  ContextMenuParams,
  'pageURL' | 'frameURL' | 'linkURL' | 'srcURL' | 'mediaType' | 'selectionText' | 'isEditable'
>

/** What the user pressed on, as items name it. */
function contextsOf(target: MenuTarget): string[] {
  const contexts = [
    ...(target.linkURL ? ['link'] : []),
    ...(target.selectionText ? ['selection'] : []),
    ...(target.isEditable ? ['editable'] : []),
    ...(['image', 'video', 'audio'].includes(target.mediaType) ? [target.mediaType] : []),
  ]
  return contexts.length === 0 ? ['page'] : contexts
}

/** The items that a menu has under `parent`, or first without one, in the order they were added. */
export function itemsFor(
  items: readonly MenuItem[],
  target: MenuTarget,
  parent?: ItemId,
): MenuItem[] {
  const contexts = contextsOf(target)
  if (target.frameURL) contexts.push('frame')
  const links = [target.linkURL, target.srcURL].filter((url) => url !== '')
  return items.filter(
    (item) =>
      (item.parentId ?? undefined) === parent &&
      item.visible !== false &&
      (item.contexts ?? ['page']).some((one) => one === 'all' || contexts.includes(one)) &&
      (item.documentUrlPatterns == null || matchesUrl(item.documentUrlPatterns, target.pageURL)) &&
      (item.targetUrlPatterns == null ||
        links.some((url) => matchesUrl(item.targetUrlPatterns!, url))),
  )
}

/**
 * The items extensions add to the pages' menu through `chrome.contextMenus`.
 * An extension adds them once, as it is turned on: Hoot keeps them.
 */
export class ExtensionMenus {
  constructor(
    private readonly tabs: ExtensionTabs,
    private readonly data: ExtensionData,
    private readonly tell: TellEvent,
  ) {}

  private items(id: string): MenuItem[] {
    return z.array(newItem).safeParse(this.data.get(id, 'menus')).data ?? []
  }

  private change(id: string, change: (items: MenuItem[]) => MenuItem[]): void {
    this.data.set(id, { menus: change(this.items(id)) })
  }

  /**
   * What `extensions` add to the menu of the page of a tab, pressed at
   * `target`: an extension's one item, or its items in a menu of its name.
   */
  template(
    extensions: readonly RunningExtension[],
    page: WebContents,
    target: MenuTarget,
  ): MenuItemConstructorOptions[] {
    return extensions
      .filter(({ manifest }) => manifest.permissions.includes('contextMenus'))
      .flatMap((extension) => {
        const items = this.items(extension.id)
        const build = (item: MenuItem): MenuItemConstructorOptions => {
          const { type = 'normal', enabled } = item
          if (type === 'separator') return { type }
          const label = menuLabel((item.title ?? '').replaceAll('%s', () => target.selectionText))
          const under = itemsFor(items, target, item.id)
          if (under.length > 0) return { label, submenu: under.map(build) }
          return {
            label,
            type: type ?? 'normal',
            checked: item.checked === true,
            enabled: enabled !== false,
            click: () => this.picked(extension, page, target, item),
          }
        }
        const top = itemsFor(items, target).map(build)
        if (top.length < 2) return top
        return [{ label: menuLabel(extension.manifest.name), submenu: top }]
      })
  }

  private picked(
    extension: RunningExtension,
    page: WebContents,
    target: MenuTarget,
    item: MenuItem,
  ): void {
    const choice = item.type === 'checkbox' || item.type === 'radio'
    if (choice) this.change(extension.id, (items) => withPicked(items, item))
    const info = {
      menuItemId: item.id,
      parentMenuItemId: item.parentId ?? undefined,
      pageUrl: target.pageURL,
      frameUrl: target.frameURL || undefined,
      linkUrl: target.linkURL || undefined,
      srcUrl: target.srcURL || undefined,
      mediaType: target.mediaType === 'none' ? undefined : target.mediaType,
      selectionText: target.selectionText || undefined,
      editable: target.isEditable,
      ...(choice && {
        wasChecked: item.checked === true,
        checked: item.type === 'radio' || item.checked !== true,
      }),
    }
    this.tell(
      'contextMenus.onClicked',
      ({ manifest }) => [info, this.tabs.has(page.id) ? this.tabs.info(page, manifest) : undefined],
      extension.id,
    )
  }

  readonly methods: ApiMethods = {
    'contextMenus.create': method([newItem], ({ extension }, [item]) =>
      this.change(extension.id, (items) => withItem(items, item)),
    ),
    'contextMenus.update': method([itemId, itemChanges], ({ extension }, [id, changes]) =>
      this.change(extension.id, (items) => withChanges(items, id, changes)),
    ),
    'contextMenus.remove': method([itemId], ({ extension }, [id]) =>
      this.change(extension.id, (items) => withoutItem(items, id)),
    ),
    'contextMenus.removeAll': ({ extension }) => this.change(extension.id, () => []),
  }
}

/** The longest label an extension's item has. */
const MAX_LABEL_LENGTH = 100

/** An extension's text as a menu's label: of one line, whose `&` is no access key. */
function menuLabel(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const label = line.length > MAX_LABEL_LENGTH ? `${line.slice(0, MAX_LABEL_LENGTH)}…` : line
  return label.replaceAll('&', '&&')
}

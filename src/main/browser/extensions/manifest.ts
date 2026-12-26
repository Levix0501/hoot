import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { Language } from '../../../shared/i18n/languages'

/** Files of an extension's icon by their sizes in pixels, or one file for every size. */
const iconFiles = z.union([z.string(), z.record(z.string(), z.string())])

/** What Hoot reads of a manifest. A part that is not as Chrome wants it counts as missing. */
const manifestFile = z.object({
  manifest_version: z.literal(3),
  name: z.string(),
  version: z.string(),
  default_locale: z.string().optional().catch(undefined),
  icons: iconFiles.optional().catch(undefined),
  action: z
    .object({
      default_title: z.string().optional(),
      default_popup: z.string().optional(),
      default_icon: iconFiles.optional(),
    })
    .optional()
    .catch(undefined),
  background: z.object({ service_worker: z.string() }).optional().catch(undefined),
  permissions: z.array(z.unknown()).optional().catch(undefined),
  host_permissions: z.array(z.unknown()).optional().catch(undefined),
  options_page: z.string().optional().catch(undefined),
  options_ui: z.object({ page: z.string() }).optional().catch(undefined),
  commands: z
    .record(z.string(), z.object({ description: z.string().optional() }))
    .optional()
    .catch(undefined),
  /** Chrome's apps and themes have these, and are no extensions. */
  app: z.never().optional(),
  theme: z.never().optional(),
})

/** What Hoot reads of an extension's manifest. */
export interface ExtensionManifest {
  name: string
  version: string
  permissions: readonly string[]
  /** The addresses it may reach, as match patterns. */
  hosts: readonly string[]
  /** Whether it has a service worker, which its events go to. */
  worker: boolean
  /** The button it has in the toolbar, and the page that opens from it; `null` when it has none. */
  action: { title: string | null; popup: string | null } | null
  /** The file of its icon; `null` when it has none. */
  icon: string | null
  /** The page of its settings; `null` when it has none. */
  options: string | null
  commands: ReadonlyArray<{ name: string; description: string }>
}

/** The pixels an icon is shown with: 20 of CSS, on a sharp display. */
const ICON_PIXELS = 40

/**
 * Of what is given by sizes in pixels, as icons are, what suits a button: the
 * smallest that is not drawn larger than it is, or else the largest.
 */
export function bestSize<T>(sizes: Readonly<Record<string, T>>): T | undefined {
  const sorted = Object.entries(sizes)
    .filter(([size]) => Number(size) > 0)
    .toSorted(([a], [b]) => Number(a) - Number(b))
  return (sorted.find(([size]) => Number(size) >= ICON_PIXELS) ?? sorted.at(-1))?.[1]
}

/** The file an icon is best shown from. */
export function iconFile(files: z.infer<typeof iconFiles> | undefined): string | undefined {
  return typeof files === 'string' ? files : bestSize(files ?? {})
}

/** The texts of a list, without what else it has: a permission may be an object, for one. */
function texts(list: readonly unknown[] = []): string[] {
  return list.filter((entry) => typeof entry === 'string')
}

/** A manifest as `chrome.runtime` or its file has it, read; `null` for one that is no extension's of today. */
export function readManifest(value: unknown): ExtensionManifest | null {
  const parsed = manifestFile.safeParse(value)
  if (!parsed.success) return null
  const manifest = parsed.data
  const { action } = manifest
  return {
    name: manifest.name,
    version: manifest.version,
    permissions: texts(manifest.permissions),
    hosts: texts(manifest.host_permissions),
    worker: manifest.background !== undefined,
    action: action
      ? { title: action.default_title ?? null, popup: action.default_popup || null }
      : null,
    icon: iconFile(manifest.icons) ?? iconFile(action?.default_icon) ?? null,
    options: manifest.options_ui?.page ?? manifest.options_page ?? null,
    commands: Object.entries(manifest.commands ?? {}).map(([name, { description = '' }]) => ({
      name,
      description,
    })),
  }
}

/** A file of JSON, which may start with a byte order mark, as some extensions' do; `null` when it cannot be read. */
async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

/** A file that an extension names by its path from its folder, which it cannot lead out of. */
export function extensionFile(folder: string, entry: string): string {
  return path.join(folder, path.normalize(`/${entry}`))
}

const localeMessages = z.record(z.string(), z.object({ message: z.string() }))

/**
 * The manifest of the extension in `folder`, with its name in `language`, as
 * far as the extension has it; `null` when there is no extension of today.
 */
export async function manifestIn(
  folder: string,
  language: Language,
): Promise<ExtensionManifest | null> {
  const value = await readJson(path.join(folder, 'manifest.json'))
  const manifest = readManifest(value)
  if (manifest === null) return null
  const key = /^__MSG_(.+)__$/.exec(manifest.name)?.[1]?.toLowerCase()
  if (key === undefined) return manifest
  const { default_locale: ownLocale = 'en' } = value as { default_locale?: string }
  // Its texts in Brazilian Portuguese, say, are in `pt_BR`, or else in `pt`.
  for (const locale of [language.replace('-', '_'), language.split('-')[0]!, ownLocale]) {
    const file = extensionFile(folder, `_locales/${locale}/messages.json`)
    const found = localeMessages.safeParse(await readJson(file)).data ?? {}
    const text = Object.entries(found).find(([name]) => name.toLowerCase() === key)
    if (text !== undefined) return { ...manifest, name: text[1].message }
  }
  return manifest
}

const ICON_TYPES: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
}

/** The largest icon shown, in bytes. */
const MAX_ICON_BYTES = 512 * 1024

/** An image of the extension in `folder` as a data URL; `null` when it cannot be read. */
export async function iconIn(folder: string, entry: string | null): Promise<string | null> {
  if (entry === null) return null
  const file = extensionFile(folder, entry)
  const image = await fs.readFile(file).catch(() => null)
  if (image === null || image.length > MAX_ICON_BYTES) return null
  const type = ICON_TYPES[path.extname(file).toLowerCase()] ?? 'image/png'
  return `data:${type};base64,${image.toString('base64')}`
}

/** The address of a page of an extension that its manifest or the extension names; `null` for none. */
export function extensionPage(id: string, entry: string | null | undefined): string | null {
  if (!entry) return null
  const root = `chrome-extension://${id}/`
  // Its own address, as `chrome.runtime.getURL` gives it, or a path from its folder.
  const page = entry.startsWith(root) ? entry : root + entry.replace(/^[/\\]+/, '')
  return URL.parse(page)?.href ?? null
}

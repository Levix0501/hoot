import fs from 'node:fs/promises'
import path from 'node:path'

/** An extension's id, which Chrome names its folder by. */
const EXTENSION_ID = /^[a-p]{32}$/

/** What Chrome installs by itself: Google Docs Offline, which only its own sites use. */
const CHROMES_OWN = new Set(['ghbmnnjooekpmoecnnnilnnbdlolhkhi'])

/** Where Google Chrome keeps its profiles, on this system. */
export function chromeFolder(
  platform: NodeJS.Platform,
  home: string,
  localAppData: string | undefined,
): string {
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Google', 'Chrome')
  }
  if (platform === 'win32') {
    const local = localAppData ?? path.join(home, 'AppData', 'Local')
    return path.join(local, 'Google', 'Chrome', 'User Data')
  }
  return path.join(home, '.config', 'google-chrome')
}

/** The names in a folder; none when it cannot be read. */
async function namesIn(folder: string): Promise<string[]> {
  return fs.readdir(folder).catch(() => [])
}

/** The numbers of the folder of an extension's version, such as `1.24.0_0`. */
function versionNumbers(name: string): number[] {
  return name.split(/[._]/).map(Number)
}

/** Whether version `a` is newer than `b`, by the names of their folders. */
export function isNewer(a: string, b: string): boolean {
  const [left, right] = [versionNumbers(a), versionNumbers(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

/**
 * The extensions that the user has in Google Chrome, in any of its profiles
 * in `folder`: the folder each is in, by its id, with the newest version of
 * those there are.
 */
export async function extensionsOfChrome(folder: string): Promise<Map<string, string>> {
  const newest = new Map<string, { version: string; folder: string }>()
  const profiles = await namesIn(folder)
  await Promise.all(
    profiles.map(async (profile) => {
      const extensions = path.join(folder, profile, 'Extensions')
      const ids = (await namesIn(extensions)).filter(
        (id) => EXTENSION_ID.test(id) && !CHROMES_OWN.has(id),
      )
      await Promise.all(
        ids.map(async (id) => {
          for (const version of await namesIn(path.join(extensions, id))) {
            const known = newest.get(id)
            if (known !== undefined && !isNewer(version, known.version)) continue
            newest.set(id, { version, folder: path.join(extensions, id, version) })
          }
        }),
      )
    }),
  )
  return new Map([...newest].map(([id, found]) => [id, found.folder]))
}

/** The extensions that come with Hoot, in `folder`: the folder each is in, by its id, which names it. */
export async function extensionsOfHoot(folder: string): Promise<Map<string, string>> {
  const ids = (await namesIn(folder)).filter((id) => EXTENSION_ID.test(id))
  return new Map(ids.map((id) => [id, path.join(folder, id)]))
}

/** Copies the files and folders in a folder, but for those named in `left` and links, which could lead out of it. */
async function copyFolder(from: string, to: string, left: readonly string[] = []): Promise<void> {
  await fs.mkdir(to, { recursive: true })
  const entries = await fs.readdir(from, { withFileTypes: true })
  // At once, as some extensions have thousands.
  await Promise.all(
    entries.map(async (entry) => {
      if (left.includes(entry.name)) return
      const source = path.join(from, entry.name)
      const target = path.join(to, entry.name)
      if (entry.isDirectory()) await copyFolder(source, target)
      else if (entry.isFile()) await fs.copyFile(source, target)
    }),
  )
}

/**
 * Copies an extension from Chrome's folder, or Hoot's, which stays as it is,
 * without what Chrome checks its files against, which Electron would delete.
 * Its manifest comes last: a copy that has it is whole.
 */
export async function copyExtension(from: string, to: string): Promise<void> {
  await fs.rm(to, { recursive: true, force: true })
  await copyFolder(from, to, ['_metadata', 'manifest.json'])
  await fs.copyFile(path.join(from, 'manifest.json'), path.join(to, 'manifest.json'))
}

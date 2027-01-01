import fs from 'node:fs/promises'
import { namedFilePath } from './file-places'

/**
 * The full path of the file that `name` names in a session that runs in
 * `folder` (see `namedFilePath`); `null` when no file is there.
 */
export async function findNamedFile(
  name: string,
  folder: string,
  home: string,
): Promise<string | null> {
  if (name.includes('\0')) return null
  const file = namedFilePath(name, folder, home)
  if (file === null) return null
  const stats = await fs.stat(file).catch(() => null)
  return stats?.isFile() === true ? file : null
}

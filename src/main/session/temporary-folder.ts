import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Where, in a session's working directory, Hoot puts the files it gives the
 * session's agent: the issue it was sent and that issue's pictures and
 * videos. Git ignores this folder by the `.gitignore` in it, which leaves the
 * rest of `.hoot` to files a project might commit.
 */
export const TEMPORARY_FOLDER = path.join('.hoot', 'tmp')

/** The `.gitignore` of `TEMPORARY_FOLDER`: Git ignores everything in it, this file included. */
const TEMPORARY_GITIGNORE = '# Created by Hoot automatically.\n*\n'

/**
 * Makes `TEMPORARY_FOLDER` in `cwd` when it is missing, with its
 * `.gitignore`, and returns its path. Both stay afterwards: another session's
 * files may be in it.
 */
export async function temporaryFolderOf(cwd: string): Promise<string> {
  const folder = path.join(cwd, TEMPORARY_FOLDER)
  await fs.mkdir(folder, { recursive: true })
  await fs
    .writeFile(path.join(folder, '.gitignore'), TEMPORARY_GITIGNORE, { flag: 'wx' })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
  return folder
}

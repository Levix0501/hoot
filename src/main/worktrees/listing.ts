import fs from 'node:fs/promises'
import path from 'node:path'
import type { FolderListing } from '../../shared/files'
import { runGit } from '../git/git'
import { changedFiles, eachLimited, type ChangedRepository } from './changes'
import type { GitContext } from './repositories'

/** The most files of a folder listed: past them, one is opened by its path. */
const MAX_FILES = 100_000

/** How many of the files changed last are listed. */
const MAX_CHANGED = 20

/**
 * The most changed files looked at for when they changed, as where a folder
 * of build output is not ignored.
 */
const MAX_CHANGED_LOOKED_AT = 5_000

/** The files of a repository that Git does not ignore, by their paths in it. */
async function repositoryFiles(context: GitContext, directory: string): Promise<string[]> {
  const listed = await runGit(
    context.git,
    ['-C', directory, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    context.env,
    { maxBuffer: 64 * 1024 * 1024 },
  )
  if (listed.code !== 0) return []
  // A repository inside it shows as its folder, and a file with a conflict once for each side.
  return [...new Set(listed.stdout.split('\0'))].filter(
    (file) => file !== '' && !file.endsWith('/'),
  )
}

/** Of the files `files` of the folder at `root`, those changed last, the last first. */
async function changedLast(root: string, files: readonly string[]): Promise<string[]> {
  const found = await eachLimited(files.slice(0, MAX_CHANGED_LOOKED_AT), async (file) => {
    const stats = await fs.stat(path.join(root, file)).catch(() => null)
    return stats?.isFile() === true ? { file, changedAt: stats.mtimeMs } : null
  })
  return found
    .filter((entry) => entry !== null)
    .toSorted((a, b) => b.changedAt - a.changedAt)
    .slice(0, MAX_CHANGED)
    .map((entry) => entry.file)
}

/**
 * The files of the folder at `root`, a project's own or a worktree, and
 * those of them changed last, of each of its repositories (`members`): what
 * the worktree changed against what a merge would take it into, or in a
 * project's own folder, what is not committed. A repository Git cannot read
 * has none.
 */
export async function readListing(
  context: GitContext,
  root: string,
  members: readonly ChangedRepository[],
): Promise<FolderListing> {
  const read = await Promise.all(
    members.map(async (member) => {
      const inFolder = (file: string) =>
        member.relativePath === '' ? file : `${member.relativePath}/${file}`
      const [files, changed] = await Promise.all([
        repositoryFiles(context, member.path),
        changedFiles(context, member),
      ])
      return { files: files.map(inFolder), changed: changed.map(inFolder) }
    }),
  )
  return {
    files: read.flatMap((member) => member.files).slice(0, MAX_FILES),
    changed: await changedLast(
      root,
      read.flatMap((member) => member.changed),
    ),
  }
}

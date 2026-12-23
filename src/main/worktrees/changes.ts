import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { WorktreeChange } from '../../shared/worktrees'
import { git, type GitContext } from './repositories'

/** A repository of a worktree whose changes are read. */
export interface ChangedRepository {
  /**
   * Its working directory in the project folder, whose checked-out commit a
   * merge would take the worktree's branch into.
   */
  repository: string
  /** Its working directory in the worktree. */
  path: string
  /** Its path from the worktree's root; empty for the project's own repository. */
  relativePath: string
}

/**
 * How many bytes of text are read: of a file, on either side, and of all
 * files together, in the order of their paths. Past them, a file is listed
 * without its text.
 */
export interface TextLimits {
  file: number
  total: number
}

export const TEXT_LIMITS: TextLimits = { file: 1024 * 1024, total: 16 * 1024 * 1024 }

/** A change as `git diff --raw -z` lists it. */
export interface RawChange {
  /** Git's letter for it: A, D, M, R, T or U. */
  status: string
  path: string
  /** Where a renamed file was. */
  oldPath: string | null
  oldMode: string
  newMode: string
  /** The object it was, all zeros where there was none. */
  oldObject: string
}

/** The changes in the output of `git diff --raw -z`. */
export function parseRawDiff(output: string): RawChange[] {
  const fields = output.split('\0')
  const changes: RawChange[] = []
  let index = 0
  while (index < fields.length) {
    const header = fields[index]
    if (!header.startsWith(':')) {
      index += 1
      continue
    }
    const [oldMode = '', newMode = '', oldObject = '', , score = ''] = header.slice(1).split(' ')
    const status = score.charAt(0)
    if (status === 'R' || status === 'C') {
      const [oldPath = '', newPath = ''] = fields.slice(index + 1, index + 3)
      changes.push({ status, path: newPath, oldPath, oldMode, newMode, oldObject })
      index += 3
    } else {
      changes.push({
        status,
        path: fields[index + 1] ?? '',
        oldPath: null,
        oldMode,
        newMode,
        oldObject,
      })
      index += 2
    }
  }
  return changes
}

/** As Git tells a file binary: a zero byte among its first 8000. */
export function isBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, 8000).includes(0)
}

const SUBMODULE_MODE = '160000'

/** Runs git with `input` as its standard input; what it printed, as bytes, and its exit code, -1 when it could not run. */
function gitWithInput(
  context: GitContext,
  args: readonly string[],
  input: string,
): Promise<{ code: number; stdout: Buffer }> {
  return new Promise((resolve) => {
    const child = spawn(context.git, args, {
      env: context.env,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    const chunks: Buffer[] = []
    const timer = setTimeout(() => child.kill(), 30_000)
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => {
      clearTimeout(timer)
      resolve({ code: -1, stdout: Buffer.alloc(0) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout: Buffer.concat(chunks) })
    })
    // Git may end before it read it all, as when it cannot run.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/**
 * The commit a merge would compare the worktree's files with: where its
 * branch and the commit checked out in the project folder parted, that
 * commit when they never met, and the empty tree when the project folder
 * has no commit.
 */
async function baseOf(context: GitContext, member: ChangedRepository): Promise<string | null> {
  const into = await git(context, [
    '-C',
    member.repository,
    'rev-parse',
    '--verify',
    '--quiet',
    'HEAD^{commit}',
  ])
  const commit = into.code === 0 ? into.stdout.trim() : ''
  if (commit === '') {
    const empty = await gitWithInput(
      context,
      ['-C', member.path, 'hash-object', '-t', 'tree', '--stdin'],
      '',
    )
    const tree = empty.stdout.toString('utf8').trim()
    return empty.code === 0 && tree !== '' ? tree : null
  }
  const parted = await git(context, ['-C', member.path, 'merge-base', 'HEAD', commit])
  const base = parted.stdout.trim()
  return parted.code === 0 && base !== '' ? base : commit
}

/** An object of Git's: its name, its type and its size in bytes. */
interface ObjectSize {
  object: string
  type: string
  size: number
}

/** The type and size of each object named, as `git cat-file --batch-check` tells them; absent for one it does not have. */
async function objectSizes(
  context: GitContext,
  directory: string,
  names: readonly string[],
): Promise<Map<string, ObjectSize>> {
  const sizes = new Map<string, ObjectSize>()
  if (names.length === 0) return sizes
  const result = await gitWithInput(
    context,
    ['-C', directory, 'cat-file', '--batch-check'],
    `${names.join('\n')}\n`,
  )
  if (result.code !== 0) return sizes
  const lines = result.stdout.toString('utf8').split('\n')
  names.forEach((name, index) => {
    const [object = '', type = '', size = ''] = (lines[index] ?? '').split(' ')
    if (type !== '' && type !== 'missing' && /^\d+$/.test(size)) {
      sizes.set(name, { object, type, size: Number(size) })
    }
  })
  return sizes
}

/** The bytes of each object, as `git cat-file --batch` prints them. */
async function readObjects(
  context: GitContext,
  directory: string,
  objects: readonly string[],
): Promise<Map<string, Buffer>> {
  const contents = new Map<string, Buffer>()
  if (objects.length === 0) return contents
  const result = await gitWithInput(
    context,
    ['-C', directory, 'cat-file', '--batch'],
    `${objects.join('\n')}\n`,
  )
  if (result.code !== 0) return contents
  const output = result.stdout
  let at = 0
  while (at < output.length) {
    const end = output.indexOf(0x0a, at)
    if (end === -1) break
    const [object = '', type = '', size = ''] = output.subarray(at, end).toString('utf8').split(' ')
    at = end + 1
    if (type === 'missing' || !/^\d+$/.test(size)) continue
    const length = Number(size)
    contents.set(object, output.subarray(at, at + length))
    // The object's bytes, then a newline.
    at += length + 1
  }
  return contents
}

/** A file of the worktree as found on disk: a file of a size, a link with its target, or nothing. */
type Found = { kind: 'file'; size: number } | { kind: 'link'; target: Buffer } | { kind: 'gone' }

async function findWorktreeFile(file: string): Promise<Found> {
  const stat = await fs.lstat(file).catch(() => null)
  if (stat === null) return { kind: 'gone' }
  if (stat.isSymbolicLink()) {
    const target = await fs.readlink(file).catch(() => null)
    return target === null ? { kind: 'gone' } : { kind: 'link', target: Buffer.from(target) }
  }
  // A folder where a file was, as a submodule's.
  return stat.isFile() ? { kind: 'file', size: stat.size } : { kind: 'gone' }
}

/** How many files are looked at or read at once. */
const CONCURRENCY = 16

/** `work` on each item, `limit` at a time, the results in the items' order. */
export async function eachLimited<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
  limit = CONCURRENCY,
): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length })
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await work(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/** A file to read, as listed: where it is and was in its repository, and the object it was. */
interface Listed {
  path: string
  oldPath: string | null
  status: WorktreeChange['status']
  /** The name of what it was, for `git cat-file`; `null` where it was not. */
  before: string | null
  submodule: boolean
}

/** What is read of a listed file: what it was and is now, and why its text is left out, if it is. */
interface Plan {
  file: Listed
  status: WorktreeChange['status']
  was: ObjectSize | undefined
  now: Found | null
  omitted: WorktreeChange['omitted']
}

/** The changed files of a repository of the worktree, against `base`, untracked ones included. */
async function listChanges(
  context: GitContext,
  member: ChangedRepository,
  base: string,
): Promise<Listed[] | null> {
  const [diff, untracked] = await Promise.all([
    git(context, ['-C', member.path, 'diff', '--raw', '-z', '-M', '--no-color', base, '--']),
    git(context, ['-C', member.path, 'ls-files', '--others', '--exclude-standard', '-z']),
  ])
  if (diff.code !== 0 || untracked.code !== 0) return null
  const listed: Listed[] = []
  for (const change of parseRawDiff(diff.stdout)) {
    const submodule = change.oldMode === SUBMODULE_MODE || change.newMode === SUBMODULE_MODE
    const was = /^0+$/.test(change.oldObject)
      ? // One with a conflict has no object listed; what it was is found by its path.
        change.status === 'U' && !change.path.includes('\n')
        ? `${base}:${change.path}`
        : null
      : change.oldObject
    listed.push({
      path: change.path,
      oldPath: change.oldPath,
      status:
        change.status === 'A'
          ? 'added'
          : change.status === 'D'
            ? 'deleted'
            : change.status === 'R'
              ? 'renamed'
              : 'modified',
      before: was,
      submodule,
    })
  }
  for (const file of untracked.stdout.split('\0')) {
    // A repository inside it shows as its folder.
    if (file === '' || file.endsWith('/')) continue
    listed.push({ path: file, oldPath: null, status: 'added', before: null, submodule: false })
  }
  return listed.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * The files a repository of a worktree changed, by their paths in it: what
 * `readChanges` tells of, without what was deleted and without submodules.
 * None when Git cannot read it.
 */
export async function changedFiles(
  context: GitContext,
  member: ChangedRepository,
): Promise<string[]> {
  const base = await baseOf(context, member)
  const listed = base === null ? null : await listChanges(context, member, base)
  return (listed ?? []).flatMap((file) =>
    file.status === 'deleted' || file.submodule ? [] : [file.path],
  )
}

/**
 * What a worktree changed, against what a merge would take it into: in each
 * of its repositories, its files now, committed or not, and those Git does
 * not ignore, against where its branch and the commit checked out in the
 * project folder parted. Paths are from the worktree's root. A repository
 * Git cannot read is left out. The texts of binary files, of submodules,
 * and of files past `limits` are left out.
 */
export async function readChanges(
  context: GitContext,
  members: readonly ChangedRepository[],
  limits: TextLimits = TEXT_LIMITS,
): Promise<WorktreeChange[]> {
  const changes: WorktreeChange[] = []
  let budget = limits.total
  for (const member of members) {
    const base = await baseOf(context, member)
    if (base === null) continue
    const listed = await listChanges(context, member, base)
    if (listed === null) continue
    const prefix = member.relativePath === '' ? '' : `${member.relativePath}/`
    const sizes = await objectSizes(
      context,
      member.path,
      listed.flatMap((file) => (file.before === null || file.submodule ? [] : [file.before])),
    )

    // What each file is now, as found on disk.
    const found = await eachLimited(listed, async (file) =>
      file.status === 'deleted' || file.submodule
        ? null
        : findWorktreeFile(path.join(member.path, file.path)),
    )

    // Which texts are read: the files' in the order of their paths, while within the limits.
    const plans = listed.map((file, index): Plan | null => {
      const was = file.before === null ? undefined : sizes.get(file.before)
      const now = found[index]
      if (file.submodule) return { file, status: file.status, was, now, omitted: 'submodule' }
      // One that was not where the branches parted is new, as one with a conflict can be.
      const status = file.status === 'modified' && was === undefined ? 'added' : file.status
      // Gone since Git listed it.
      if (now?.kind === 'gone' && status !== 'deleted') return null
      const nowSize = now?.kind === 'file' ? now.size : now?.kind === 'link' ? now.target.length : 0
      const wasSize = was?.size ?? 0
      if (wasSize > limits.file || nowSize > limits.file || wasSize + nowSize > budget) {
        return { file, status, was, now, omitted: 'large' }
      }
      budget -= wasSize + nowSize
      return { file, status, was, now, omitted: null }
    })

    const read = plans.filter((plan): plan is Plan => plan !== null && plan.omitted === null)
    const [objects, files] = await Promise.all([
      readObjects(
        context,
        member.path,
        read.flatMap((plan) => (plan.was === undefined ? [] : [plan.was.object])),
      ),
      eachLimited(read, async (plan) =>
        plan.now?.kind === 'file'
          ? fs.readFile(path.join(member.path, plan.file.path)).catch(() => null)
          : null,
      ),
    ])
    const bytesNow = new Map(read.map((plan, index) => [plan, files[index]]))

    for (const plan of plans) {
      if (plan === null) continue
      const { file, status, was, now } = plan
      const before = was === undefined ? null : (objects.get(was.object) ?? null)
      const after = now?.kind === 'link' ? now.target : (bytesNow.get(plan) ?? null)
      const omitted =
        plan.omitted ??
        ((before !== null && isBinary(before)) || (after !== null && isBinary(after))
          ? 'binary'
          : null)
      changes.push({
        path: prefix + file.path,
        oldPath: file.oldPath === null ? null : prefix + file.oldPath,
        status,
        before: omitted === null && before !== null ? before.toString('utf8') : null,
        after: omitted === null && after !== null ? after.toString('utf8') : null,
        omitted,
      })
    }
  }
  return changes
}

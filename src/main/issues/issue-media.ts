import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  givenMediaNames,
  ISSUE_MEDIA_NAME_BYTES,
  isIssueMediaName,
  issueMediaExtension,
  issueMediaName,
  issueMediaNames,
  issueMediaPathType,
  issueMediaReference,
  withMediaPaths,
  withMediaReferences,
  type AddIssueMediaResult,
} from '../../shared/issue-media'
import { temporaryFolderOf } from '../session/temporary-folder'

/** Where Hoot keeps the pictures and videos of issues in a user data directory, beside its database. */
export function issueMediaFolder(userData: string): string {
  return path.join(userData, 'data', 'issue-media')
}

/** The folder, in `.hoot/tmp` of an agent's working directory, it is given the pictures and videos in. */
export const GIVEN_MEDIA_FOLDER = 'media'

/**
 * How long a file is kept while no description refers to it: one pasted into
 * a description that is still being written, or taken out of one, which undo
 * may bring back.
 */
export const UNREFERENCED_GRACE_MS = 24 * 60 * 60 * 1000

/** What keeps pictures and videos of issues, as far as giving them to agents goes: this computer or another. */
export interface IssueMediaSource {
  /** How large the file kept under `name` is, in bytes; `null` when there is none. */
  size(name: string): Promise<number | null>
  /** Copies the file kept under `name` to `destination`, in place of what is there. */
  copy(name: string, destination: string): Promise<void>
  /**
   * Where the file kept under `name` is on this computer, which an agent
   * here opens as it is; absent for another computer's files, which are
   * copied here for it.
   */
  location?(name: string): string | null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code
}

/**
 * A description as an agent working in `cwd` is given it: with the path of
 * each picture and video kept for it in place of the reference to it. Those
 * this computer keeps are given where they are; those of another computer
 * are copied into `.hoot/tmp/media` of `cwd` first, and a copy made before,
 * as large as the file, is used again. Pictures and videos the description
 * shows by their paths are given as they are, and a file `source` no longer
 * keeps stays a reference. Rejects with what went wrong when a copy cannot
 * be made.
 */
export async function givenIssueMedia(
  markdown: string,
  cwd: string,
  source: IssueMediaSource,
): Promise<string> {
  const names = issueMediaNames(markdown)
  if (names.length === 0) return markdown
  const paths = new Map<string, string>()
  if (source.location !== undefined) {
    for (const name of names) {
      const location = (await source.size(name)) === null ? null : source.location(name)
      if (location !== null) paths.set(name, location)
    }
    return withMediaPaths(markdown, (name) => paths.get(name) ?? null)
  }
  try {
    const given = path.join(await temporaryFolderOf(cwd), GIVEN_MEDIA_FOLDER)
    await fs.mkdir(given, { recursive: true })
    for (const name of names) {
      const size = await source.size(name)
      if (size === null) continue
      const copy = path.join(given, name)
      const before = await fs.stat(copy).catch(() => null)
      if (before?.size !== size) await source.copy(name, copy)
      paths.set(name, copy)
    }
  } catch (error) {
    throw new Error(
      `Could not give the agent the issue's pictures and videos: ${errorMessage(error)}`,
      { cause: error },
    )
  }
  return withMediaPaths(markdown, (name) => paths.get(name) ?? null)
}

/**
 * A description an agent wrote, with the reference to each file `source`
 * keeps in place of the path of it the agent was given (see
 * `givenIssueMedia`), so that it shows as the one it came from does.
 */
export async function writtenIssueMedia(
  markdown: string,
  source: IssueMediaSource,
): Promise<string> {
  const kept = new Set<string>()
  for (const name of givenMediaNames(markdown)) {
    if ((await source.size(name)) !== null) kept.add(name)
  }
  return withMediaReferences(markdown, (name) => kept.has(name))
}

/**
 * The pictures and videos of issues' descriptions that are in no file of
 * this computer: pasted from the clipboard, or sent from another computer.
 * They are kept in a folder of their own, each under a random name with the
 * extension of its type. Nothing changes a file once kept: a description
 * that no longer needs it leaves it for `removeUnreferenced`. A file of this
 * computer's is not copied: a description shows it where it is (see
 * `inPlace`).
 */
export class IssueMediaStore implements IssueMediaSource {
  constructor(readonly folder: string) {}

  /** Keeps the bytes of a picture or a video of the type `type`. Types the window cannot show are refused. */
  async add(type: string, bytes: Uint8Array): Promise<AddIssueMediaResult> {
    const extension = issueMediaExtension(type)
    if (extension === null) {
      return { kind: 'error', message: `Files of the type "${type}" cannot be added to an issue.` }
    }
    try {
      await fs.mkdir(this.folder, { recursive: true })
      for (;;) {
        const name = issueMediaName(randomBytes(ISSUE_MEDIA_NAME_BYTES).toString('hex'), extension)
        try {
          await fs.writeFile(path.join(this.folder, name), bytes, { flag: 'wx' })
          return { kind: 'added', reference: issueMediaReference(name) }
        } catch (error) {
          // A name taken already, which random names next to never are.
          if (errorCode(error) !== 'EEXIST') throw error
        }
      }
    } catch (error) {
      return { kind: 'error', message: errorMessage(error) }
    }
  }

  /**
   * What refers to the picture or the video at `file`, a path on this
   * computer, for a description to show it where it is, uncopied: the path
   * itself; or why it cannot: a file the window does not show, by the
   * extension of its name, or no file at all.
   */
  async inPlace(file: string): Promise<AddIssueMediaResult> {
    if (issueMediaPathType(file) === null) {
      return { kind: 'error', message: `"${path.basename(file)}" cannot be shown in an issue.` }
    }
    const stats = await fs.stat(file).catch(() => null)
    if (stats === null || !stats.isFile()) {
      return { kind: 'error', message: `"${file}" is not a file.` }
    }
    return { kind: 'added', reference: file }
  }

  /** Where the file kept under `name` is; `null` for a name Hoot never gives. */
  location(name: string): string | null {
    return isIssueMediaName(name) ? path.join(this.folder, name) : null
  }

  async size(name: string): Promise<number | null> {
    const location = this.location(name)
    if (location === null) return null
    const stats = await fs.stat(location).catch(() => null)
    return stats?.isFile() === true ? stats.size : null
  }

  async copy(name: string, destination: string): Promise<void> {
    const location = this.location(name)
    if (location === null) throw new Error(`"${name}" is not a file of an issue.`)
    await fs.copyFile(location, destination)
  }

  /**
   * Up to `length` bytes of a picture or a video, from `start`, with the size
   * of the whole file: of the one kept under `file`, or of the one at `file`,
   * a path on this computer, which a description shows it from where it is;
   * `null` when there is no such file, and for any other file.
   */
  async read(
    file: string,
    start: number,
    length: number,
  ): Promise<{ bytes: Uint8Array; size: number } | null> {
    const location = this.location(file) ?? (issueMediaPathType(file) === null ? null : file)
    if (location === null) return null
    let handle: fs.FileHandle
    try {
      handle = await fs.open(location, 'r')
    } catch {
      return null
    }
    try {
      const stats = await handle.stat()
      if (!stats.isFile()) return null
      const { size } = stats
      const count = Math.max(0, Math.min(length, size - start))
      const bytes = new Uint8Array(count)
      let read = 0
      while (read < count) {
        const { bytesRead } = await handle.read(bytes, read, count - read, start + read)
        if (bytesRead === 0) break
        read += bytesRead
      }
      return { bytes: bytes.subarray(0, read), size }
    } finally {
      await handle.close()
    }
  }

  /**
   * Removes the files no description refers to (`referenced` holds the names
   * that are), except those kept within `UNREFERENCED_GRACE_MS` of `now`.
   * Returns how many it removed.
   */
  async removeUnreferenced(referenced: ReadonlySet<string>, now: number): Promise<number> {
    const names = await fs.readdir(this.folder).catch(() => [] as string[])
    let removed = 0
    for (const name of names) {
      if (!isIssueMediaName(name) || referenced.has(name)) continue
      const location = path.join(this.folder, name)
      const stats = await fs.stat(location).catch(() => null)
      if (stats === null || !stats.isFile()) continue
      // When it was kept: a copy may keep the time its source was last changed.
      const kept = Math.max(stats.mtimeMs, stats.ctimeMs, stats.birthtimeMs)
      if (now - kept < UNREFERENCED_GRACE_MS) continue
      await fs.rm(location, { force: true }).then(
        () => (removed += 1),
        () => {},
      )
    }
    return removed
  }
}

import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { ChosenFolder, CloneFolder, ProjectSource } from '../../shared/new-projects'
import { displayPath } from '../../shared/paths'
import { isWithin } from '../../shared/worktrees'
import { deleteFolder } from '../worktrees/delete-folder'
import type { GitContext } from '../worktrees/repositories'
import { startClone, type Clone } from './clone'
import { prepareRepository, type PreparedRepository } from './prepare-repository'
import { resolveProjectRoot } from './project-root'
import { parseRepositoryAddress } from './repository-address'

/** How many names the folder of a clone is tried with: its repository's, then with `-2` on. */
const FOLDER_NAMES = 1_000

export interface NewProjectsOptions {
  /** How to run git, resolved for each operation; rejects while it is not installed. */
  gitContext(): Promise<GitContext>
  home: string
  /** The folders that hold all of the user's files (see `PrepareOptions`). */
  personalFolders(): readonly string[]
  /** The roots of the projects in the list, in its order. */
  projectRoots(): readonly string[]
}

/** A clone, until it has ended, and nothing is left of one that failed. */
interface CloneUnderWay {
  clone: Clone
  cancelled: boolean
  /** Settles then: with why it failed, or `null`. */
  settled: Promise<string | null>
}

/** A new project's folder, by its root, or why there is none: `null` once it was cancelled. */
export type MadeFolder = { ok: true; root: string } | { ok: false; message: string | null }

/**
 * Makes the folders of new projects: one of this computer's as it is, or a
 * new one a repository is cloned into, ready for worktrees either way (see
 * `prepareRepository`).
 */
export class NewProjects {
  private readonly clones = new Set<CloneUnderWay>()
  /** The folders being made ready, by their roots: two at once would undo each other's work. */
  private readonly preparing = new Map<string, Promise<PreparedRepository>>()

  constructor(private readonly options: NewProjectsOptions) {}

  /** A folder the user chose for a new project, as its root (see `resolveProjectRoot`). */
  async chosen(folder: string): Promise<ChosenFolder> {
    const found = await this.rootOf(folder)
    if (!found.ok) return { kind: 'error', message: found.message }
    const { root } = found
    return {
      kind: 'chosen',
      path: root,
      shownParent: this.shown(path.dirname(root)),
      name: path.basename(root) || root,
    }
  }

  /**
   * Where the repository at an address would be cloned to, without creating
   * anything: into a new folder in `parent`, or where most projects are.
   */
  async cloneFolder(address: string, parent: string | null): Promise<CloneFolder> {
    const folder = parent ?? (await this.usualParent())
    const repository = parseRepositoryAddress(address)
    let name: string | null = null
    for (const candidate of repository === null ? [] : folderNames(repository.name)) {
      name = candidate
      if (!(await exists(path.join(folder, candidate)))) break
    }
    return { parent: folder, shownParent: this.shown(folder), name }
  }

  /**
   * Makes the folder of a new project; `onProgress` hears how far along a
   * clone is, in percent. One that cannot be made ready for worktrees makes
   * a project too, which is made ready once it needs to be. A clone that
   * fails or is cancelled leaves nothing behind.
   */
  async make(source: ProjectSource, onProgress: (percent: number) => void): Promise<MadeFolder> {
    try {
      const made =
        source.kind === 'folder'
          ? await this.rootOf(source.path)
          : await this.clone(source.address, source.parent, onProgress)
      if (made.ok) await this.prepare(made.root)
      return made
    } catch (error) {
      return { ok: false, message: (error as Error).message }
    }
  }

  /** Cancels the clones under way; settles once nothing is left of them. */
  async cancel(): Promise<void> {
    const clones = [...this.clones]
    for (const underWay of clones) {
      underWay.cancelled = true
      underWay.clone.stop()
    }
    await Promise.all(clones.map(({ settled }) => settled))
  }

  /** Makes a project's folder ready for worktrees (see `prepareRepository`). */
  prepare(root: string): Promise<PreparedRepository> {
    const underWay = this.preparing.get(root)
    if (underWay) return underWay
    const prepared = this.options
      .gitContext()
      .then((context) =>
        prepareRepository(root, { ...context, personalFolders: this.options.personalFolders() }),
      )
      .catch((error: unknown) => ({ ok: false as const, message: (error as Error).message }))
      .finally(() => this.preparing.delete(root))
    this.preparing.set(root, prepared)
    return prepared
  }

  /** The root of the project a folder makes: without Git, which would tell, the folder itself. */
  private async rootOf(
    folder: string,
  ): Promise<{ ok: true; root: string } | { ok: false; message: string }> {
    const context = await this.options.gitContext().catch(() => null)
    if (context === null) {
      return fs.realpath(folder).then(
        (root) => ({ ok: true, root }),
        (error: Error) => ({ ok: false, message: error.message }),
      )
    }
    const resolved = await resolveProjectRoot(folder, context)
    switch (resolved.kind) {
      case 'ok':
        return { ok: true, root: resolved.root }
      case 'bare':
        return { ok: false, message: messages().projects.bare }
      case 'unknown-main-worktree':
        return { ok: false, message: messages().projects.unknownMainWorktree }
      case 'error':
        return { ok: false, message: resolved.message }
    }
  }

  private async clone(
    address: string,
    parent: string | null,
    onProgress: (percent: number) => void,
  ): Promise<MadeFolder> {
    const repository = parseRepositoryAddress(address)
    if (repository === null) return { ok: false, message: 'Invalid address.' }
    const context = await this.options.gitContext()
    const folder = await makeFolder(parent ?? (await this.usualParent()), repository.name)
    const clone = startClone(context, repository.url, folder, onProgress)
    const settled = clone.ended.then(async (problem) => {
      if (problem !== null) await deleteFolder(folder)
      return problem
    })
    const underWay: CloneUnderWay = { clone, cancelled: false, settled }
    this.clones.add(underWay)
    const problem = await settled
    this.clones.delete(underWay)
    if (problem === null) return { ok: true, root: await fs.realpath(folder) }
    return { ok: false, message: underWay.cancelled ? null : problem }
  }

  /**
   * The folder most projects are in, and of several with as many, the last
   * one's; the home folder without any. One inside a project does not count.
   */
  private async usualParent(): Promise<string> {
    const roots = this.options.projectRoots()
    const counts = new Map<string, number>()
    for (const parent of roots.map((root) => path.dirname(root))) {
      if (roots.some((root) => isWithin(parent, root)) || !(await isDirectory(parent))) continue
      const count = (counts.get(parent) ?? 0) + 1
      // The last one counted comes last.
      counts.delete(parent)
      counts.set(parent, count)
    }
    const most = Math.max(...counts.values())
    return [...counts].findLast(([, count]) => count === most)?.[0] ?? this.options.home
  }

  /** A folder as shown before the name of one in it. */
  private shown(folder: string): string {
    const shown = displayPath(folder, this.options.home)
    return shown.endsWith(path.sep) ? shown : `${shown}${path.sep}`
  }
}

async function exists(file: string): Promise<boolean> {
  return (await fs.lstat(file).catch(() => null)) !== null
}

async function isDirectory(directory: string): Promise<boolean> {
  return (await fs.stat(directory).catch(() => null))?.isDirectory() ?? false
}

function* folderNames(name: string): Generator<string> {
  yield name
  for (let number = 2; number <= FOLDER_NAMES; number++) yield `${name}-${number}`
}

/** Makes a new folder in another, by the first of its names that is not taken. */
async function makeFolder(parent: string, name: string): Promise<string> {
  let taken: unknown
  for (const candidate of folderNames(name)) {
    const folder = path.join(parent, candidate)
    try {
      await fs.mkdir(folder)
      return folder
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      taken = error
    }
  }
  throw taken
}

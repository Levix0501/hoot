import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

/**
 * How the name of a worktree's folder starts once the folder is moved aside
 * to be deleted (see `moveAside`). Worktree folders are named after
 * branches, which cannot start with a dot, so no worktree's folder has such
 * a name.
 */
export const DELETING_PREFIX = '.hoot-deleting-'

/**
 * The errors moving or deleting an entry is tried again on, those `fs.rm`
 * tries again on with `maxRetries`, as a file in use on Windows gives for a
 * moment, and the access Windows denies a folder a process has just let go.
 */
const RETRY_CODES = new Set(['EACCES', 'EBUSY', 'EMFILE', 'ENFILE', 'ENOTEMPTY', 'EPERM'])
/** How many times moving or deleting an entry is tried again, waiting 100 ms longer each time: 5.5 s in all. */
const RETRIES = 10
const RETRY_DELAY = 100

/** The result of moving a folder aside: where it is now, or why it could not be moved. */
export type MovedAside = { ok: true; folder: string } | { ok: false; message: string }

/**
 * Moves a worktree's folder aside, under a name of its own in the same
 * folder (see `DELETING_PREFIX`), which takes a moment on the same disk
 * however large the folder is: the worktree is gone from where it was at
 * once, whole, and what is in it can be deleted later (see `deleteFolder`).
 * On Windows a folder a program still works in cannot be moved, nor one
 * that a program that just ended has not let go yet: moving it is tried
 * again for a few seconds.
 */
export async function moveAside(folder: string): Promise<MovedAside> {
  const aside = path.join(
    path.dirname(folder),
    `${DELETING_PREFIX}${randomBytes(6).toString('hex')}`,
  )
  const problem = await withRetries(() => fs.promises.rename(folder, aside))
  return problem === null ? { ok: true, folder: aside } : { ok: false, message: problem }
}

/**
 * Moves a folder moved aside (see `moveAside`) back to where it was, as when
 * the worktree could not be removed after all; returns why it could not.
 */
export function moveBack(aside: string, folder: string): Promise<string | null> {
  return withRetries(() => fs.promises.rename(aside, folder))
}

/**
 * Deletes a folder and everything in it. Unlike Git for Windows by default,
 * Node.js takes paths longer than 260 characters, as in a `node_modules`,
 * and it deletes a junction, as pnpm makes on Windows, or a symbolic link
 * without following it. Returns why it could not delete everything, or
 * `null`, within seconds of meeting a file that stays undeletable.
 */
export async function deleteFolder(folder: string): Promise<string | null> {
  let names: string[]
  try {
    names = await fs.promises.readdir(folder)
  } catch (error) {
    // Gone already.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    return errorMessage(error)
  }
  // Entry by entry, so that one that stays undeletable is tried again alone.
  for (const name of names) {
    const entry = path.join(folder, name)
    const problem = await withRetries(() => fs.promises.rm(entry, { recursive: true, force: true }))
    if (problem !== null) return problem
  }
  return withRetries(() => fs.promises.rm(folder, { recursive: true, force: true }))
}

/**
 * The folders moved aside to be deleted in a folder (see `moveAside`), as
 * one that Hoot quit while deleting leaves behind.
 */
export async function foldersMovedAside(parent: string): Promise<string[]> {
  const names = await fs.promises.readdir(parent).catch(() => [] as string[])
  return names
    .filter((name) => name.startsWith(DELETING_PREFIX))
    .map((name) => path.join(parent, name))
}

/**
 * Runs a change to the file system, trying it again a few times when it
 * fails as a file in use on Windows can for a moment, and returns why it
 * failed, or `null`. Tried again as a whole, not with `fs.rm`'s
 * `maxRetries`: those tries are made again in every folder, each time with
 * all the tries in the folders inside it, so that one file that stays
 * undeletable deep in a `node_modules` kept a deletion going practically
 * forever.
 */
async function withRetries(change: () => Promise<void>): Promise<string | null> {
  for (let retry = 1; ; retry++) {
    try {
      await change()
      return null
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (retry > RETRIES || code === undefined || !RETRY_CODES.has(code)) {
        return errorMessage(error)
      }
      await delay(retry * RETRY_DELAY)
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

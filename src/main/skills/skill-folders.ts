import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { SkillFolder } from '../../shared/skills'
import type { ListedSkill, SkillsList } from '../../skills/protocol'

/**
 * The two folders of a place that agents look for skills in, and what is
 * where in them, for the agents that are to have a skill: its folder in one
 * of them, and where it is in both, a link to it in the other, as the skills
 * program leaves them. They may be otherwise, with a copy in each or with
 * links to a folder elsewhere, and stay as they are then.
 */

/** Moves a folder to the trash. */
export type Trash = (folder: string) => Promise<void>

async function isLink(entry: string): Promise<boolean> {
  return (await fs.lstat(entry)).isSymbolicLink()
}

/** What an entry leads to in the end; `null` where nothing is. */
function realPath(entry: string): Promise<string | null> {
  return fs.realpath(entry).catch(() => null)
}

/** Links to a folder, by its real path, relative to the link, as the skills program does. */
async function link(folder: string, at: string): Promise<void> {
  if (process.platform === 'win32') return fs.symlink(folder, at, 'junction')
  await fs.symlink(path.relative(await fs.realpath(path.dirname(at)), folder), at)
}

/** Puts a folder in the place of a link to it, or leaves both as they were. */
async function moveOver(folder: string, at: string): Promise<void> {
  await fs.unlink(at)
  try {
    await fs.rename(folder, at)
  } catch (error) {
    // As Windows does not move a folder with a file that is open.
    await link(await fs.realpath(folder), at)
    throw error
  }
}

/** Whether the two folders are apart, rather than one of them a link to the other. */
export async function foldersApart(folders: SkillsList['folders']): Promise<boolean> {
  const claude = await realPath(folders.claude)
  return claude === null || claude !== (await realPath(folders.shared))
}

/** Puts a skill in one of the folders too, for the agents that look there. */
export async function addToFolder(
  { paths }: Pick<ListedSkill, 'paths'>,
  folder: SkillFolder,
  folders: SkillsList['folders'],
): Promise<void> {
  const from = paths[folder === 'claude' ? 'shared' : 'claude']
  if (paths[folder] !== null || from === null) return
  const to = path.join(folders[folder], path.basename(from))
  // A link that leads nowhere is what a deleted skill leaves.
  if ((await realPath(to)) === null) await fs.rm(to, { force: true })
  else throw new Error(messages().settings.skills.pathTaken(to))
  await fs.mkdir(folders[folder], { recursive: true })
  if (folder === 'claude' || (await isLink(from))) {
    return link(await fs.realpath(from), to)
  }
  // The folder itself belongs in the shared one, where the skills program updates it.
  await fs.rename(from, to)
  await link(await fs.realpath(to), from)
}

/** Takes a skill that is in both folders out of one of them. */
export async function removeFromFolder(
  { paths }: Pick<ListedSkill, 'paths'>,
  folder: SkillFolder,
  trash: Trash,
): Promise<void> {
  const from = paths[folder]
  const kept = paths[folder === 'claude' ? 'shared' : 'claude']
  if (from === null || kept === null) return
  const real = await fs.realpath(from)
  if (await isLink(from)) {
    await fs.unlink(from)
    if ((await realPath(kept)) !== null) return
    // It led through the one removed.
    await fs.unlink(kept)
    return link(real, kept)
  }
  if ((await fs.realpath(kept)) === real) return moveOver(from, kept)
  // A copy of its own.
  await trash(from)
}

/**
 * Puts what the shared folder has of a skill in the place of the copy that
 * Claude Code's has, where each has one: the skills program updates the
 * shared one alone.
 */
export async function refreshCopy({
  paths: { claude, shared },
}: Pick<ListedSkill, 'paths'>): Promise<void> {
  if (claude === null || shared === null || (await isLink(claude))) return
  if ((await realPath(claude)) === (await realPath(shared))) return
  const next = path.join(path.dirname(claude), `.${path.basename(claude)}.new`)
  await fs.rm(next, { recursive: true, force: true })
  await fs.cp(await fs.realpath(shared), next, { recursive: true, verbatimSymlinks: true })
  await fs.rm(claude, { recursive: true })
  await fs.rename(next, claude)
}

/** Deletes a skill from both folders: its own folders go to the trash, not those a link leads to. */
export async function trashSkill(
  { paths }: Pick<ListedSkill, 'paths'>,
  trash: Trash,
): Promise<void> {
  const links: string[] = []
  for (const entry of [paths.shared, paths.claude]) {
    // Gone already where one folder is a link to the other.
    if (entry === null || (await fs.lstat(entry).catch(() => null)) === null) continue
    if (await isLink(entry)) links.push(entry)
    else await trash(entry)
  }
  for (const entry of links) await fs.unlink(entry)
}

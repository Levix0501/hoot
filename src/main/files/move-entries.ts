import fs from 'node:fs/promises'
import path from 'node:path'
import {
  entryName,
  HIDDEN_ENTRY_NAMES,
  isFolderPath,
  isMarkdownPath,
  parentPath,
  shownPath,
  type AddressChanges,
  type EntryMove,
  type MoveEntriesResult,
} from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import { eachLimited } from '../worktrees/changes'
import { DEPENDENCY_DIRECTORIES } from '../worktrees/repositories'
import {
  documentAddresses,
  entryKey,
  mayHaveAddress,
  movedAddress,
  MovedEntries,
  namesFinder,
} from './document-addresses'
import { entryLocation, readFile, renameEntry, writeTextFile } from './folder-files'

/** The longest document whose addresses are read, in characters, which takes about a second. */
const MAX_DOCUMENT_LENGTH = 1_500_000

/** How often a document is read again because something else changed it meanwhile. */
const WRITE_TRIES = 3

/** The parts of a path on disk, from the root of its disk. */
function partsOf(location: string): string[] {
  return location.slice(path.parse(location).root.length).split(path.sep).filter(Boolean)
}

/**
 * The Markdown documents in the folder at `location`, by their paths from it,
 * with those that Git ignores, but not those of packages.
 */
async function documentsIn(location: string): Promise<string[]> {
  const entries = await fs.readdir(location, { withFileTypes: true }).catch(() => [])
  const found = await Promise.all(
    entries.map(async (entry) => {
      const { name } = entry
      if (entry.isFile()) return isMarkdownPath(name) ? [name] : []
      const isLeftOut = HIDDEN_ENTRY_NAMES.has(name) || DEPENDENCY_DIRECTORIES.has(name)
      if (!entry.isDirectory() || isLeftOut) return []
      const inside = await documentsIn(path.join(location, name))
      return inside.map((document) => `${name}/${document}`)
    }),
  )
  return found.flat()
}

/** What of a move is not there: the entry, or else the folder it would go in. */
async function missingFrom(folder: string, { from, to }: EntryMove): Promise<string> {
  const source = entryLocation(folder, from)
  const isThere =
    source !== null &&
    (await fs.lstat(source).then(
      () => true,
      () => false,
    ))
  return isThere ? parentPath(to) : from
}

/** What each address was before the changes `changes`, by what it is since, asked for in their order. */
function earlierAddresses(
  changes: AddressChanges | undefined,
): (written: string) => string | undefined {
  const earlier = new Map<string, string[]>()
  for (const { from, to } of changes?.addresses ?? []) {
    earlier.set(to, [...(earlier.get(to) ?? []), from])
  }
  return (written) => {
    const addresses = earlier.get(written)
    return addresses !== undefined && addresses.length > 1 ? addresses.shift() : addresses?.[0]
  }
}

/**
 * Changes the addresses of a document of the folder that no longer lead where
 * they did (see `movedAddress`), which are among those `mayChange` takes (see
 * `mayHaveAddress`); one that led to nothing stays. `earlier` is what an
 * earlier move changed in it. Resolves with what changed, with `null` when
 * nothing did, or with `failed` when the document could not be changed.
 */
async function updateDocument(
  folder: string,
  document: EntryMove,
  moved: MovedEntries,
  mayChange: (text: string) => boolean,
  earlier: AddressChanges | undefined,
): Promise<AddressChanges | 'failed' | null> {
  const location = entryLocation(folder, document.to)
  const stats = location === null ? null : await fs.lstat(location).catch(() => null)
  // What a link leads to is a document of its own.
  if (stats?.isFile() !== true) return null
  const { root } = path.parse(folder)
  const isThere = (place: readonly string[]) =>
    fs.stat(path.join(root, ...place)).then(
      () => true,
      () => false,
    )
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const file = await readFile(folder, document.to)
    if (file.kind !== 'text') return null
    if (earlier === undefined && !mayHaveAddress(file.content, mayChange)) return null
    if (file.content.length > MAX_DOCUMENT_LENGTH) return 'failed'
    const earlierOf = earlierAddresses(earlier)
    const addresses: AddressChanges['addresses'] = []
    const changed = new Set<string>()
    let text = ''
    let end = 0
    for (const address of documentAddresses(file.content)) {
      const { written: from } = address
      const now = movedAddress(address, document, moved, earlierOf(from))
      const to = now !== null && (await isThere(now.place)) ? now.written : from
      addresses.push({ from, to })
      if (to === from) continue
      changed.add(to)
      text += file.content.slice(end, address.start) + to
      end = address.end
    }
    if (changed.size === 0) return null
    text += file.content.slice(end)
    const result = await writeTextFile(folder, document.to, text, file.version, file.bom)
    if (result.kind === 'saved') {
      return { document: document.to, addresses: addresses.filter(({ to }) => changed.has(to)) }
    }
    if (result.kind !== 'changed') return result.kind === 'missing' ? null : 'failed'
  }
  return 'failed'
}

/**
 * Moves entries of the panel's folder, one after another as `renameEntry`
 * does, then changes the Markdown documents whose links and pictures no longer
 * lead where they did: those that moved, on their own or with a folder, and
 * those of `files`, the folder's files before the move that Git does not
 * ignore, that lead to what moved. `earlier` is what an earlier move changed,
 * when this one takes it back.
 */
export async function moveEntries(
  folder: string,
  moves: readonly EntryMove[],
  files: readonly string[],
  earlier: readonly AddressChanges[],
): Promise<MoveEntriesResult> {
  const moved: EntryMove[] = []
  const failed: { entry: string; message: string }[] = []
  for (const move of moves) {
    const result = await renameEntry(folder, move.from, move.to)
    if (result.kind === 'renamed') moved.push(move)
    else {
      const message =
        result.kind === 'exists'
          ? messages().files.exists(shownPath(move.to))
          : result.kind === 'missing'
            ? messages().files.gone(shownPath(await missingFrom(folder, move)))
            : result.message
      failed.push({ entry: move.from, message })
    }
  }
  if (moved.length === 0) return { kind: 'moved', failed, changed: [], unchanged: [] }

  const entries = new MovedEntries(partsOf(folder), moved)
  const mayLeadToMoved = namesFinder(moved.map(({ from }) => entryName(from)))
  /** Tells what may be an address of a document that no longer leads where it did. */
  const mayChange = ({ from, to }: EntryMove) => {
    // One that moved on its own may have any.
    if (entries.has(from)) return () => true
    // What went with a document in its folder is where it was from there.
    return from === to
      ? mayLeadToMoved
      : (text: string) => mayLeadToMoved(text) || text.includes('..')
  }
  const went = await Promise.all(
    moved.map(async ({ from, to }) => {
      const location = isFolderPath(to) ? entryLocation(folder, to) : null
      const documents = location === null ? [] : await documentsIn(location)
      return [from, ...documents.map((document) => `${from}${document}`)]
    }),
  )
  // The same path can be written in two ways: as Git has it, and as the disk does.
  const documents = new Map(
    [...files, ...went.flat()].filter(isMarkdownPath).map((file) => [entryKey(file), file]),
  )
  const changesOf = new Map(earlier.map((changes) => [entryKey(changes.document), changes]))
  const updates = await eachLimited([...documents], async ([key, from]) => {
    const document = { from, to: entries.pathOf(from) }
    const update = await updateDocument(
      folder,
      document,
      entries,
      mayChange(document),
      changesOf.get(key),
    )
    return { document: document.to, update }
  })
  return {
    kind: 'moved',
    failed,
    changed: updates.flatMap(({ update }) =>
      update === null || update === 'failed' ? [] : [update],
    ),
    unchanged: updates.flatMap(({ document, update }) => (update === 'failed' ? [document] : [])),
  }
}

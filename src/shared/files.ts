/**
 * The files of a session's folder, as the file panel shows and edits them.
 *
 * An entry of the folder is named by its path from the folder, its parts
 * joined with `/` whatever the system: `src/index.ts`. A folder's path ends
 * with `/` (`src/`), as the panel's tree takes it; the folder itself is `''`.
 * A file outside the folder, open in a tab among the folder's sessions, is
 * named by its full path, its parts joined the same way (see
 * {@link isOutsidePath}).
 */

/** Files larger than this many bytes are not opened: too large to edit or show here. */
export const MAX_OPENED_FILE_BYTES = 10 * 1024 * 1024

/** Files larger than this many bytes are not added to a folder: pictures pasted into a document. */
export const MAX_ADDED_FILE_BYTES = 100 * 1024 * 1024

/** The extensions of Markdown files, in lowercase, which the panel shows formatted. */
const MARKDOWN_EXTENSIONS: ReadonlySet<string> = new Set(['markdown', 'md'])

/**
 * Entries every folder listing leaves out, as Visual Studio Code's Explorer
 * does by default (its `files.exclude`): the folders where version control
 * keeps its data, and the files Finder and File Explorer leave behind.
 */
export const HIDDEN_ENTRY_NAMES: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  'CVS',
  '.DS_Store',
  'Thumbs.db',
])

export interface FolderEntry {
  name: string
  directory: boolean
}

export type ListFolderResult =
  | { kind: 'listed'; entries: FolderEntry[] }
  /** The folder is no longer there. */
  | { kind: 'missing' }
  | { kind: 'error'; message: string }

/**
 * What a file was like when it was read or written: saving compares it with
 * the file to find out whether anything else changed the file since.
 */
export interface FileVersion {
  /** When the file was last changed, as `fs.Stats.mtimeMs` gives it. */
  mtimeMs: number
  /** Its size in bytes. */
  size: number
}

export type ReadFileResult =
  | {
      kind: 'text'
      /** The file's text, without the byte order mark it may start with. */
      content: string
      version: FileVersion
      /** Whether the file starts with a UTF-8 byte order mark, which saving keeps. */
      bom: boolean
      /**
       * The folder that stands for the panel's in what a file outside it
       * refers to (see `referencedEntry`), in full and with `/` at its end:
       * the project's folder or the worktree the file is in, or the folder
       * right around it.
       */
      top?: string
    }
  /** A picture, which the panel shows rather than edits. */
  | { kind: 'image'; bytes: Uint8Array<ArrayBuffer>; version: FileVersion }
  /** Not UTF-8 text: a binary file, or text in another encoding. */
  | { kind: 'not-text' }
  /** Larger than {@link MAX_OPENED_FILE_BYTES}. */
  | { kind: 'too-large'; size: number }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }

export type WriteFileResult =
  | { kind: 'saved'; version: FileVersion }
  /**
   * The file changed after it was read, so it was not written: whatever
   * changed it would lose its change.
   */
  | { kind: 'changed' }
  /** The file is no longer there, so it was not written. */
  | { kind: 'missing' }
  | { kind: 'error'; message: string }

export type AddFileResult =
  /** The file is in the folder, at `file`: its path from the folder. */
  { kind: 'added'; file: string } | { kind: 'error'; message: string }

export type CreateEntryResult =
  | { kind: 'created' }
  /** Something has the name already, which creating would have written over. */
  | { kind: 'exists' }
  | { kind: 'error'; message: string }

export type RenameEntryResult =
  | { kind: 'renamed' }
  /** Something else has the new name already, which renaming would have written over. */
  | { kind: 'exists' }
  /** The entry is no longer there. */
  | { kind: 'missing' }
  | { kind: 'error'; message: string }

/** An entry of a folder that moves: where it is, and the path it gets. */
export interface EntryMove {
  from: string
  to: string
}

/** What changed in a document as entries moved: the addresses of its links and pictures. */
export interface AddressChanges {
  /** The document, by its path once the entries moved. */
  document: string
  /**
   * How each address was written, and how it is now, in their order in it:
   * those that changed, and those that did not but are written as one that did.
   */
  addresses: { from: string; to: string }[]
}

export type MoveEntriesResult =
  | {
      kind: 'moved'
      /** The entries that did not move; every other one did. */
      failed: { entry: string; message: string }[]
      /** The documents changed so that their links and pictures lead where they did. */
      changed: AddressChanges[]
      /** The documents that could not be changed so, by their paths once the entries moved. */
      unchanged: string[]
    }
  | { kind: 'error'; message: string }

export type TrashEntriesResult =
  /** Every entry but those of `failed` went to the Trash, or was gone already. */
  | { kind: 'trashed'; failed: { entry: string; message: string }[] }
  | { kind: 'error'; message: string }

/** The folder a file panel shows: a project's own folder, or one of its worktrees. */
export interface PanelFolder {
  projectRoot: string
  /** The worktree's root, or `null` for the project's own folder. */
  worktreePath: string | null
}

/** The key a folder's state is kept under: its root. */
export function folderKey(folder: PanelFolder): string {
  return folder.worktreePath ?? folder.projectRoot
}

/**
 * Stands for a folder where files are open in the row of tabs of no folder,
 * as while Hoot has no project: every file there is outside it, named by its
 * full path (see {@link isOutsidePath}). No folder has its root, as folders'
 * are absolute paths.
 */
export const CHATS_FOLDER: PanelFolder = { projectRoot: 'chats', worktreePath: null }

/** The files of a folder, as what opens one by its name lists them. */
export interface FolderListing {
  /** The files Git does not ignore, by their paths from the folder. */
  files: string[]
  /** Those of them changed and not merged yet, the one changed last first (see `readListing`). */
  changed: string[]
}

/** A file that a path typed or pasted leads to. */
export interface FoundFile {
  /** Its path from the folder it was looked for in, or its full path when it is outside. */
  path: string
  /** The folder it is in, as it is shown: from that folder, or in full, `~` being the home folder. */
  folder: string
}

/** Some lines of a text file, as a preview of it shows them. */
export interface FilePreview {
  text: string
  /** The number of the first of them in the file. */
  from: number
}

/** Whether a path names a folder: it ends with `/`. */
export function isFolderPath(entry: string): boolean {
  return entry.endsWith('/')
}

/**
 * Whether a path is that of a file outside the folder: a full one, such as
 * `/Users/me/notes.md`, or `C:/Users/me/notes.md` on Windows.
 */
export function isOutsidePath(path: string): boolean {
  return /^(?:\/|[A-Za-z]:\/)/.test(path)
}

/** An entry's path as messages show it: a folder's without its last `/`. */
export function shownPath(entry: string): string {
  return isFolderPath(entry) ? entry.slice(0, -1) : entry
}

/** The last part of a path: `index.ts` of `src/index.ts`, `src` of `src/`. */
export function entryName(entry: string): string {
  const parts = entry.split('/').filter((part) => part !== '')
  return parts.at(-1) ?? ''
}

/**
 * The extension of an entry's name, in lowercase and without its dot: `svg`
 * of `assets/logo.SVG`; `null` for a name without one, such as `.env`.
 */
export function entryExtension(entry: string): string | null {
  const name = entryName(entry)
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null
}

/** An entry's name without its extension: `logo` of `assets/logo.svg`, `.env` of `.env`. */
export function entryStem(entry: string): string {
  const name = entryName(entry)
  return entryExtension(name) === null ? name : name.slice(0, name.lastIndexOf('.'))
}

/** How many names a new file tries before giving up: `image.png`, `image-1.png`… */
const FILE_NAME_TRIES = 1000

/**
 * The names a new file tries in turn, until it finds one that nothing in its
 * folder has: `name`, then with `-1`, `-2`… before its extension.
 */
export function* fileNames(name: string): Generator<string> {
  yield name
  const dot = name.lastIndexOf('.')
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let number = 1; number < FILE_NAME_TRIES; number++) {
    yield `${stem}-${number}${extension}`
  }
}

/** Whether an entry is a Markdown file, by its extension: `README.md`, `notes.markdown`. */
export function isMarkdownPath(entry: string): boolean {
  if (isFolderPath(entry)) return false
  const extension = entryExtension(entry)
  return extension !== null && MARKDOWN_EXTENSIONS.has(extension)
}

/** The names files go by without an extension, such as those that tools and code hosts look for. */
const NAMES_WITHOUT_EXTENSION: ReadonlySet<string> = new Set([
  'Appfile',
  'AUTHORS',
  'Brewfile',
  'BUILD',
  'Caddyfile',
  'CNAME',
  'CODEOWNERS',
  'Containerfile',
  'COPYING',
  'Dockerfile',
  'Earthfile',
  'Fastfile',
  'Gemfile',
  'GNUmakefile',
  'Jenkinsfile',
  'Justfile',
  'justfile',
  'LICENCE',
  'LICENSE',
  'Makefile',
  'makefile',
  'NOTICE',
  'OWNERS',
  'Pipfile',
  'Podfile',
  'Procfile',
  'Rakefile',
  'Tiltfile',
  'Vagrantfile',
  'VERSION',
  'WORKSPACE',
])

/**
 * Whether a name is one that files go by: with an extension, or without one,
 * as `Makefile` and `.gitignore` are. What follows a dot is an extension only
 * when it can be one: `v1.2`, `2026.12.26 Review` and `1. Start` have none.
 */
export function isFileName(name: string): boolean {
  return (
    name.startsWith('.') || /\.(?:[a-z][\w+~-]*)?$/i.test(name) || NAMES_WITHOUT_EXTENSION.has(name)
  )
}

/** The name a new file gets for the one typed: a Markdown file's, unless files go by that (see {@link isFileName}). */
export function newFileName(typed: string): string {
  return isFileName(typed) ? typed : `${typed}.md`
}

/** The path of an entry of the folder `parent` (`''` for the folder itself). */
export function childPath(parent: string, entry: FolderEntry): string {
  return `${parent}${entry.name}${entry.directory ? '/' : ''}`
}

/** The path of the folder an entry is in: `docs/` of `docs/a.md`, `''` for one at the top. */
export function parentPath(entry: string): string {
  const trimmed = isFolderPath(entry) ? entry.slice(0, -1) : entry
  const slash = trimmed.lastIndexOf('/')
  return slash === -1 ? '' : trimmed.slice(0, slash + 1)
}

/**
 * The folder that takes what is put at the entry `entry`, such as a new file:
 * itself for a folder, and the one it is in for a file; `''` is the folder
 * itself.
 */
export function folderAt(entry: string): string {
  return entry === '' || isFolderPath(entry) ? entry : parentPath(entry)
}

/**
 * Whether `path` is the entry `entry`, or for a folder one of the entries in
 * it, however deep: `docs/a.md` is in `docs/`, and `docs/` itself too.
 */
export function isInEntry(path: string, entry: string): boolean {
  return path === entry || (isFolderPath(entry) && path.startsWith(entry))
}

/**
 * The path `path` has once the entry `from` is named `to`: `to` for the entry
 * itself, the new path of one in it for a folder (`lib/a.ts` of `src/a.ts`
 * once `src/` is `lib/`), and `null` for any other entry.
 */
export function renamedPath(path: string, from: string, to: string): string | null {
  if (!isInEntry(path, from)) return null
  return `${to}${path.slice(from.length)}`
}

/**
 * How the entries `entries` move into the folder `into` (`''` for the folder
 * itself), keeping their names: those in another of them go with it. Those
 * that are in there already stay, and so does a folder that would go into
 * itself.
 */
export function movesInto(entries: readonly string[], into: string): EntryMove[] {
  return outermostEntries(entries)
    .filter((entry) => parentPath(entry) !== into && !isInEntry(into, entry))
    .map((from) => ({ from, to: `${into}${from.slice(parentPath(from).length)}` }))
}

/**
 * What a file is named by where its name is edited on its own: a Markdown
 * file without its extension, which it keeps, and any other by its whole name.
 */
export function editedName(file: string): string {
  return isMarkdownPath(file) ? entryStem(file) : entryName(file)
}

/**
 * The path a file has once `name` is typed in place of its {@link editedName}:
 * beside where it was, a Markdown file with the extension it had, unless one
 * of Markdown was typed. `null` for what is not a file's name.
 */
export function renamedFile(file: string, name: string): string | null {
  const typed = name.trim()
  if (typed === '' || typed.includes('/')) return null
  const kept = isMarkdownPath(file) && !isMarkdownPath(typed)
  const extension = kept ? entryName(file).slice(entryStem(file).length) : ''
  const path = `${parentPath(file)}${typed}${extension}`
  return isEntryPath(path) ? path : null
}

/**
 * The entries of `entries` that no other of them holds, in their order: a
 * folder's, without those in it, which go with it.
 */
export function outermostEntries(entries: readonly string[]): string[] {
  const unique = new Set(entries)
  const isHeld = (entry: string): boolean => {
    const parent = parentPath(entry)
    return parent !== '' && (unique.has(parent) || isHeld(parent))
  }
  return [...unique].filter((entry) => !isHeld(entry))
}

/** A reference that names its scheme, such as `https://…` or `mailto:…`, or a host (`//…`). */
const ABSOLUTE_REFERENCE = /^(?:[A-Za-z][A-Za-z\d+.-]*:|\/\/)/

/** A part of a reference with its `%xx` escapes decoded; itself when they are not valid. */
export function decodePart(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** The path of a reference, without its query and fragment. */
export function referencePath(reference: string): string {
  return reference.replace(/[?#].*$/s, '')
}

/**
 * The parts of the path that a link or picture refers to, from those of the
 * folder its document is in, `from`, as GitHub reads it: from those of `top`
 * for a reference that starts with `/`, without its query and fragment, and
 * with its `%20`s and the like decoded. `null` for one with a scheme or a
 * host, one to a place in the document itself (`#usage`), and one that leads
 * out of everything.
 */
export function followReference(
  reference: string,
  from: readonly string[],
  top: readonly string[],
): string[] | null {
  if (ABSOLUTE_REFERENCE.test(reference)) return null
  const target = referencePath(reference)
  if (target === '') return null
  const parts = [...(target.startsWith('/') ? top : from)]
  for (const step of target.split('/').map(decodePart)) {
    if (step.includes('/') || step.includes('\0')) return null
    if (step === '' || step === '.') continue
    if (step !== '..') parts.push(step)
    else if (parts.pop() === undefined) return null
  }
  return parts
}

/**
 * The entry of the folder that a link or picture of the file `document`
 * refers to, as GitHub reads it: `docs/images/a.png` for `images/a.png` in
 * `docs/a.md`, `images/a.png` for `../images/a.png` there, and from the top
 * of the folder for a reference that starts with `/`. Its query and fragment
 * are left out and its `%20`s and the like decoded. A reference ending with
 * `/` names a folder. `null` for one with a scheme or a host, one to a place
 * in the document itself (`#usage`), and one that leads out of the folder.
 * For a document outside the folder, `top` stands for it: the folder right
 * around the document, unless another is given (see `ReadFileResult`).
 */
export function referencedEntry(
  document: string,
  reference: string,
  top = isOutsidePath(document) ? parentPath(document) : '',
): string | null {
  if (top !== '') {
    const entry = referencedEntry(document.slice(top.length), reference)
    return entry === null ? null : `${top}${entry}`
  }
  const parts = followReference(reference, parentPath(document).split('/').filter(Boolean), [])
  if (parts === null || parts.length === 0) return null
  const entry = `${parts.join('/')}${referencePath(reference).endsWith('/') ? '/' : ''}`
  return isEntryPath(entry) ? entry : null
}

/**
 * The reference from the file `document` to `entry`, another entry of the
 * folder, which {@link referencedEntry} reads back as `entry`: `a.png` for
 * `docs/a.png` from `docs/a.md`, `../images/a.png` for `images/a.png` there.
 * Both are full paths for a document outside the folder.
 */
export function entryReference(document: string, entry: string): string {
  const from = parentPath(document).split('/').filter(Boolean)
  const to = entry.replace(/^\/+/, '').split('/')
  let shared = 0
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/')
}

/**
 * Whether `entry` is a path the panel may name: relative, with no empty, `.`
 * or `..` parts. A folder path ends with a single `/`; `''` is the folder
 * itself. The main process also checks that the path stays in the folder.
 */
export function isEntryPath(entry: string): boolean {
  if (entry === '') return true
  if (entry.includes('\0')) return false
  const parts = (isFolderPath(entry) ? entry.slice(0, -1) : entry).split('/')
  return parts.every((part) => part !== '' && part !== '.' && part !== '..')
}

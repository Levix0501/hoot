import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { messages } from '../../shared/i18n/messages'
import {
  chatMediaKind,
  type ChatMedia,
  type ChatMediaAttached,
  type ChatMediaPick,
  type ChatMediaSource,
} from '../../shared/issue-chat'

/** The name of a copy: 24 hex digits, as an issue's media are named, and the file's extension. */
const COPY_NAME = /^[0-9a-f]{24}(\.[a-z0-9]{1,10})?$/

/** The most of a copy the window is given to show; a larger one shows as a file. */
const MAX_SHOWN_BYTES = 64 * 1024 * 1024

/** The largest copy a thumbnail is made of; a larger one shows its kind's icon. */
export const MAX_THUMBNAIL_BYTES = 40 * 1024 * 1024

/** How long a thumbnail may take to make; one that takes longer is not waited for. */
const THUMBNAIL_TIMEOUT_MS = 5000

/**
 * Makes a picture of what a file holds, as the system's file manager shows
 * it, as the `data:` URL of a PNG; `null`, or a failure, where it makes none.
 */
export type MakeThumbnail = (file: string) => Promise<string | null>

/**
 * How the open dialog that picks what to attach is set up for `pick`: one
 * dialog takes files and folders together on macOS only, so elsewhere a
 * pick of both takes files.
 */
export function attachDialogProperties(
  pick: ChatMediaPick,
  platform: NodeJS.Platform,
): ('openFile' | 'openDirectory' | 'multiSelections')[] {
  if (pick === 'folders') return ['openDirectory', 'multiSelections']
  if (pick === 'any' && platform === 'darwin') {
    return ['openFile', 'openDirectory', 'multiSelections']
  }
  return ['openFile', 'multiSelections']
}

/** Whether a file attached as it is may be read for the window to show it: a picture or a video, by its whole path. */
const shownAsItIs = (file: string): boolean =>
  path.isAbsolute(file) && chatMediaKind('', path.basename(file)) !== 'file'

/**
 * What is attached in the Tasks page's chat. A file or a folder dropped
 * or picked is not copied: the agent is given its own path, and the window
 * shows it from there. A file pasted, which is in no file, is kept in a
 * folder of Hoot's own, as a copy the agent is given the path of. The
 * window keeps the conversation, and says which copies it no longer needs.
 */
export class ChatMediaStore {
  /** The thumbnail being made, which the next one waits for. */
  private thumbnailing: Promise<unknown> = Promise.resolve()

  /**
   * `makeThumbnail` is `null` where the system makes no thumbnails, and
   * `thumbnailTimeout` is how long, in milliseconds, a thumbnail may take.
   */
  constructor(
    private readonly folder: string,
    private readonly makeThumbnail: MakeThumbnail | null = null,
    private readonly thumbnailTimeout = THUMBNAIL_TIMEOUT_MS,
  ) {}

  /**
   * Attaches what the window attaches: a file or a folder at its path, as it
   * is, or a pasted file's content, of which it keeps a copy.
   */
  async save(source: ChatMediaSource): Promise<ChatMedia> {
    const id = randomBytes(12).toString('hex')
    if (source.path !== '') {
      const found = path.isAbsolute(source.path)
        ? await fs.stat(source.path).catch(() => null)
        : null
      if (found === null || (!found.isFile() && !found.isDirectory())) {
        throw new Error(messages().tasks.writer.onlyFilesAndFolders)
      }
      const attached = path.resolve(source.path)
      if (found.isDirectory()) {
        return { id, path: attached, name: path.basename(attached) || attached, kind: 'folder' }
      }
      const name = source.name === '' ? path.basename(attached) : source.name
      return { id, path: attached, name, kind: chatMediaKind(source.type, name) }
    }
    if (source.bytes === null) throw new Error(messages().tasks.writer.nothingToAttach)
    await fs.mkdir(this.folder, { recursive: true })
    const extension = path.extname(source.name).toLowerCase()
    const name = /^\.[a-z0-9]{1,10}$/.test(extension) ? `${id}${extension}` : id
    const target = path.join(this.folder, name)
    await fs.writeFile(target, source.bytes)
    return {
      id,
      path: target,
      name: source.name === '' ? 'file' : source.name,
      kind: chatMediaKind(source.type, source.name),
    }
  }

  /** Attaches the files and folders picked, by their paths, as `save` does each. */
  async saveAll(paths: readonly string[]): Promise<ChatMediaAttached> {
    const done: ChatMediaAttached = { attached: [], failed: [] }
    for (const picked of paths) {
      const name = path.basename(picked) || picked
      try {
        done.attached.push(await this.save({ name, type: '', path: picked, bytes: null }))
      } catch (error) {
        done.failed.push({ name, message: error instanceof Error ? error.message : String(error) })
      }
    }
    return done
  }

  /**
   * What a picture or a video attached holds, for the window to show: a copy
   * of this store's, or a file at its path that is one by the extension of
   * its name; `null` for any other file, and for one too large.
   */
  async read(file: string): Promise<Uint8Array | null> {
    if (!this.owns(file) && !shownAsItIs(file)) return null
    const found = await fs.stat(file).catch(() => null)
    if (found === null || !found.isFile() || found.size > MAX_SHOWN_BYTES) return null
    return fs.readFile(file).catch(() => null)
  }

  /**
   * A thumbnail of a file attached, which the window shows it by: `null` for
   * none, as for no file by its whole path, one too large, and one that
   * takes too long. One is made at a time.
   */
  async thumbnail(file: string): Promise<string | null> {
    const make = this.makeThumbnail
    if (make === null || !path.isAbsolute(file)) return null
    const found = await fs.stat(file).catch(() => null)
    if (found === null || !found.isFile() || found.size > MAX_THUMBNAIL_BYTES) return null
    const made = this.thumbnailing.then(() =>
      Promise.race([
        make(file).catch(() => null),
        delay(this.thumbnailTimeout, null, { ref: false }),
      ]),
    )
    this.thumbnailing = made
    return made
  }

  /** Removes copies the window no longer needs, of those that are this store's; never what was attached as it is. */
  async discard(files: readonly string[]): Promise<void> {
    await Promise.all(
      files.filter((file) => this.owns(file)).map((file) => fs.rm(file, { force: true })),
    ).catch(() => {})
  }

  /** Whether `file` names one of this store's copies, and nothing else. */
  owns(file: string): boolean {
    return (
      path.isAbsolute(file) &&
      path.dirname(path.resolve(file)) === path.resolve(this.folder) &&
      COPY_NAME.test(path.basename(file))
    )
  }
}

import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  chatMediaKind,
  MAX_CHAT_MEDIA_BYTES,
  type ChatMedia,
  type ChatMediaAttached,
  type ChatMediaPick,
  type ChatMediaSource,
} from '../../shared/issue-chat'

/** The name of a copy: 24 hex digits, as an issue's media are named, and the file's extension. */
const COPY_NAME = /^[0-9a-f]{24}(\.[a-z0-9]{1,10})?$/

/** The most of a copy the window is given to show; a larger one shows as a file. */
const MAX_SHOWN_BYTES = 64 * 1024 * 1024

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

/**
 * The copies of what is attached in the All work page's chat, in a folder
 * of Hoot's own: the agent is given their paths, and the window shows them.
 * A folder attached is not copied: the agent is given its own path. The
 * window keeps the conversation, and says which copies it no longer needs.
 */
export class ChatMediaStore {
  constructor(private readonly folder: string) {}

  /**
   * Keeps a copy of a file the window attaches: of the file at its path, or
   * of a pasted one's content. A folder is attached as it is.
   */
  async save(source: ChatMediaSource): Promise<ChatMedia> {
    const id = randomBytes(12).toString('hex')
    if (source.path !== '') {
      const found = await fs.stat(source.path).catch(() => null)
      if (found?.isDirectory() && path.isAbsolute(source.path)) {
        const folder = path.resolve(source.path)
        return { id, path: folder, name: path.basename(folder) || folder, kind: 'folder' }
      }
      if (found === null || !found.isFile()) {
        throw new Error('Only files and folders can be attached.')
      }
      if (found.size > MAX_CHAT_MEDIA_BYTES) throw new Error('The file is too large.')
    } else if (source.bytes === null) {
      throw new Error('There is nothing to attach.')
    }
    await fs.mkdir(this.folder, { recursive: true })
    const extension = path.extname(source.name).toLowerCase()
    const name = /^\.[a-z0-9]{1,10}$/.test(extension) ? `${id}${extension}` : id
    const target = path.join(this.folder, name)
    if (source.path !== '') await fs.copyFile(source.path, target)
    else await fs.writeFile(target, source.bytes!)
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

  /** What a copy holds, for the window to show; `null` for no copy of this store's, or one too large. */
  async read(file: string): Promise<Uint8Array | null> {
    if (!this.owns(file)) return null
    const found = await fs.stat(file).catch(() => null)
    if (found === null || !found.isFile() || found.size > MAX_SHOWN_BYTES) return null
    return fs.readFile(file).catch(() => null)
  }

  /** Removes copies the window no longer needs, of those that are this store's; never a folder. */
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

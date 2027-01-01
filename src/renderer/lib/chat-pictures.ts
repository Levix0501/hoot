import type { ChatViewItem, ToolCall } from '../../shared/chat-view'
import { picturesOf, toolPictureUrl } from '../../shared/chat-view-pictures'
import { issueMediaFileOf, issueMediaPathType, issueMediaUrl } from '../../shared/issue-media'
import { splitPath } from './call-words'

/** A picture a chat shows. */
export interface ChatPicture {
  /** The window's address of it. */
  src: string
  /** What it is called: the name of its file, or what the tool was told that gave it back. */
  name: string
  /**
   * The path of the file it is, or is of, which can have changed since a tool
   * gave it back; `null` where there is none that is known.
   */
  path: string | null
}

/** Whether a file is a picture that shows as one. */
export function isPictureFile(file: string): boolean {
  return issueMediaPathType(file)?.startsWith('image/') === true
}

/** The picture in a file, by its path, as it is now. */
export function filePicture(path: string): ChatPicture {
  return { src: issueMediaUrl(null, path), name: splitPath(path).name, path }
}

/** What is known of a picture by its address alone. */
export function pictureAt(src: string): ChatPicture {
  const path = issueMediaFileOf(new URL(src).pathname)
  return path === null ? { src, name: '', path } : filePicture(path)
}

/** The path of the file that a picture shows as it is now; `null` for one that shows what a tool gave back. */
export function shownFile({ src, path }: ChatPicture): string | null {
  return path !== null && src === issueMediaUrl(null, path) ? path : null
}

/** The pictures that calls of tools gave back, the first first. */
export function toolPictures(sessionId: string, calls: readonly ToolCall[]): ChatPicture[] {
  return calls.flatMap(({ id, name, subject, file, pictures = 0 }) => {
    const path = file !== null && issueMediaPathType(file) !== null ? file : null
    return Array.from({ length: pictures }, (_, index) => ({
      src: toolPictureUrl({ sessionId, call: id, index }),
      name: path === null ? subject || name : splitPath(path).name,
      path,
    }))
  })
}

/**
 * The pictures of a conversation, each once, in the order they come in it;
 * `written` has those of a text that its agent wrote.
 */
export function chatPictures(
  sessionId: string,
  items: readonly ChatViewItem[],
  written: (text: string) => readonly ChatPicture[],
): ChatPicture[] {
  const pictures = items.flatMap((item): readonly ChatPicture[] => {
    switch (item.kind) {
      case 'message':
        return picturesOf(item.text).pictures.map(filePicture)
      case 'prose':
        return written(item.text)
      case 'calls':
        return toolPictures(sessionId, item.calls)
      default:
        return []
    }
  })
  return [...new Map(pictures.map((picture) => [picture.src, picture])).values()]
}

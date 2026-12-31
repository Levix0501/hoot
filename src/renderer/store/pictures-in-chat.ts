import { chatPictures, filePicture, pictureAt, type ChatPicture } from '../lib/chat-pictures'
import { CHAT_READERS } from '../lib/chat-readers'
import { linkedFile } from '../lib/file-mentions'
import { isPictureFile } from '../lib/file-previews'
import { markdownHtml } from '../lib/markdown-html'
import { shownChat, useChatViews } from './chat-view-store'
import { knownFile } from './named-files'

/** The pictures in a Markdown text of a session's agent, as `Prose` shows them: those in files that are there, and in no link. */
function writtenPictures(sessionId: string, text: string): ChatPicture[] {
  if (!text.includes('![')) return []
  const template = document.createElement('template')
  template.innerHTML = markdownHtml(text)
  return [...template.content.querySelectorAll('img')].flatMap((picture) => {
    const mention =
      picture.closest('a') === null ? linkedFile(picture.getAttribute('src') ?? '') : null
    const file = mention === null ? null : knownFile(sessionId, mention.path)
    return file !== null && isPictureFile(file) ? [filePicture(file)] : []
  })
}

/** The pictures of a session's conversation as it shows, in the order they come in it. */
export function picturesInChat(sessionId: string): ChatPicture[] {
  const { views, rewinds } = useChatViews.getState()
  const view = views[sessionId]
  if (view === undefined || view.tool === null) return []
  const { content } = shownChat(view, rewinds[sessionId])
  const items = CHAT_READERS[view.tool].items(content.rows ?? [], false)
  return chatPictures(sessionId, items, (text) => writtenPictures(sessionId, text))
}

/** The picture of a session's chat that shows from the address `src`. */
export function pictureInChat(sessionId: string, src: string): ChatPicture {
  return picturesInChat(sessionId).find((picture) => picture.src === src) ?? pictureAt(src)
}

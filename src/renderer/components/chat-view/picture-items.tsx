import {
  Copy01Icon,
  Download04Icon,
  FolderOpenIcon,
  MessageAdd01Icon,
} from '@hugeicons/core-free-icons'
import { fileManagerName } from '../../../shared/file-manager'
import { api } from '../../lib/api'
import type { ChatPicture } from '../../lib/chat-pictures'
import { useMessages } from '../../lib/messages'
import { copyPicture, savePicture } from '../../lib/picture-actions'
import { addChatPicture } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { ContextMenuItem } from '../ui/context-menu'
import type { ChatSession } from './chat-session'

/** What the context menu of a picture of a chat has. */
export function PictureItems({ session, picture }: { session: ChatSession; picture: ChatPicture }) {
  const t = useMessages()
  const { addToMessage, copy, saveAs } = t.chatView.picture
  const { path } = picture
  return (
    <>
      {session.writes && (
        <ContextMenuItem onClick={() => void addChatPicture(session.id, picture)}>
          <Icon icon={MessageAdd01Icon} />
          {addToMessage}
        </ContextMenuItem>
      )}
      <ContextMenuItem onClick={() => void copyPicture(picture)}>
        <Icon icon={Copy01Icon} />
        {copy}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => void savePicture(picture)}>
        <Icon icon={Download04Icon} />
        {saveAs}
      </ContextMenuItem>
      {path !== null && (
        <ContextMenuItem onClick={() => api.revealNamedFile(path)}>
          <Icon icon={FolderOpenIcon} />
          {t.common.revealIn(fileManagerName(api.platform))}
        </ContextMenuItem>
      )}
    </>
  )
}

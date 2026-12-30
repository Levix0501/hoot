import {
  ArrowUpRight01Icon,
  ComputerTerminal01Icon,
  Copy01Icon,
  FolderOpenIcon,
  InternetIcon,
} from '@hugeicons/core-free-icons'
import { useState, type ComponentProps } from 'react'
import { isHtmlPath } from '../../../shared/browser'
import { fileManagerName } from '../../../shared/file-manager'
import { markdownLink } from '../../../shared/links'
import { api } from '../../lib/api'
import { splitPath } from '../../lib/call-words'
import type { ChatPicture } from '../../lib/chat-pictures'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { writeInTerminal } from '../../lib/write-in-terminal'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import { pictureInChat } from '../../store/pictures-in-chat'
import { Icon } from '../icon'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../ui/context-menu'
import { useChatSession } from './chat-session'
import { PictureItems } from './picture-items'

/** Something in a chat that has a menu. */
type Target =
  | { kind: 'command'; text: string }
  | { kind: 'picture'; picture: ChatPicture }
  /** One by its full path. */
  | { kind: 'file'; file: string }
  /** A page, and what the link to it says. */
  | { kind: 'page'; address: string; label: string }

/** The address of the picture of a chat that `place` is on, if it is on one. */
export function pictureUnder(place: EventTarget): string | null {
  if (!(place instanceof Element)) return null
  return place.closest<HTMLElement>('[data-picture]')?.dataset.picture ?? null
}

/** What a place in a session's chat is on that has a menu, if on any. */
function targetAt(sessionId: string, place: EventTarget): Target | null {
  if (!(place instanceof Element)) return null
  const element = place.closest<HTMLElement>(
    '[data-picture], [data-file], [data-page], [data-command]',
  )
  const { picture: src, file, page, label = '', command: text } = element?.dataset ?? {}
  if (src !== undefined) return { kind: 'picture', picture: pictureInChat(sessionId, src) }
  if (file !== undefined) return { kind: 'file', file }
  if (page !== undefined) return { kind: 'page', address: page, label }
  return text === undefined ? null : { kind: 'command', text }
}

/** What can be done with a command. */
function CommandItems({ sessionId, text }: { sessionId: string; text: string }) {
  const { card } = useMessages().chatView
  return (
    <>
      <ContextMenuItem onClick={() => void writeInTerminal(sessionId, text)}>
        <Icon icon={ComputerTerminal01Icon} />
        {card.openInTerminal}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => api.writeClipboardText(text)}>
        <Icon icon={Copy01Icon} />
        {card.copyCommand}
      </ContextMenuItem>
    </>
  )
}

/** What can be done with a file, by its full path. */
function FileItems({ sessionId, file }: { sessionId: string; file: string }) {
  const { chatView, common } = useMessages()
  const { openInApp, preview, couldNotOpen } = chatView.file
  return (
    <>
      <ContextMenuItem
        onClick={async () => {
          if (!(await api.openNamedFileInApp(file))) toast.error(couldNotOpen(splitPath(file).name))
        }}
      >
        <Icon icon={ArrowUpRight01Icon} />
        {openInApp}
      </ContextMenuItem>
      {isHtmlPath(file) && (
        <ContextMenuItem
          onClick={async () => {
            const address = await api.typedFileAddress(file)
            if (address !== null) useAppStore.getState().openLinkedPage(sessionId, address)
          }}
        >
          <Icon icon={InternetIcon} />
          {preview}
        </ContextMenuItem>
      )}
      <ContextMenuItem onClick={() => api.revealNamedFile(file)}>
        <Icon icon={FolderOpenIcon} />
        {common.revealIn(fileManagerName(api.platform))}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => api.writeClipboardText(file)}>
        <Icon icon={Copy01Icon} />
        {common.copyPath}
      </ContextMenuItem>
    </>
  )
}

/** What can be done with a link to a page. */
function PageItems({
  sessionId,
  address,
  label,
}: {
  sessionId: string
  address: string
  label: string
}) {
  const { open, openHere, copy, copyAsMarkdown } = useMessages().chatView.link
  return (
    <>
      <ContextMenuItem onClick={() => api.openExternalLink(address)}>
        <Icon icon={ArrowUpRight01Icon} />
        {open}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => useAppStore.getState().openLinkedPage(sessionId, address)}>
        <Icon icon={InternetIcon} />
        {openHere}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => api.writeClipboardText(address)}>
        <Icon icon={Copy01Icon} />
        {copy}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => api.writeClipboardText(markdownLink(label, address))}>
        <Icon icon={Copy01Icon} />
        {copyAsMarkdown}
      </ContextMenuItem>
    </>
  )
}

/** The page of a chat, `props`, with the menus of what is in it: a right click anywhere else does nothing. */
export function ChatMenu(props: ComponentProps<'section'>) {
  const session = useChatSession()
  const [target, setTarget] = useState<Target | null>(null)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        className="select-auto"
        render={<section {...props} />}
        onContextMenu={(event) => {
          const at = targetAt(session.id, event.target)
          if (at === null) event.preventBaseUIHandler()
          else {
            session.preview.close()
            setTarget(at)
          }
        }}
      />
      <ContextMenuContent className="w-auto" finalFocus={focusAfterOverlay} data-testid="chat-menu">
        {target?.kind === 'command' && <CommandItems sessionId={session.id} text={target.text} />}
        {target?.kind === 'picture' && <PictureItems session={session} picture={target.picture} />}
        {target?.kind === 'file' && <FileItems sessionId={session.id} file={target.file} />}
        {target?.kind === 'page' && (
          <PageItems sessionId={session.id} address={target.address} label={target.label} />
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

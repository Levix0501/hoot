import { MessageSquarePlusIcon } from 'lucide-react'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { contextMenuParts, dropdownMenuParts } from './menu-parts'
import { NewChatMenuEntries } from './new-session-menu-entries'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'

/**
 * The sidebar's New chat row, below Tasks: a click on it, or a right click,
 * opens the agents a chat can start with, this computer's and the others',
 * and picking one starts a chat with it.
 */
export function NewChatItem() {
  const t = useMessages()
  const newChat = useAppStore((state) => state.newChat)
  return (
    <ContextMenu>
      <DropdownMenu>
        <ContextMenuTrigger render={<SidebarMenuItem data-testid="new-chat" />}>
          <DropdownMenuTrigger
            render={<SidebarMenuButton data-testid="new-chat-button" />}
            // Shaded while its menu is open, as under the pointer.
            className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
          >
            <MessageSquarePlusIcon />
            <span>{t.sidebar.newChat}</span>
          </DropdownMenuTrigger>
        </ContextMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-auto min-w-48"
          finalFocus={focusAfterOverlay}
        >
          <NewChatMenuEntries
            components={dropdownMenuParts}
            onSelect={(agentId, computerId) => void newChat(agentId, computerId)}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <NewChatMenuEntries
          components={contextMenuParts}
          onSelect={(agentId, computerId) => void newChat(agentId, computerId)}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

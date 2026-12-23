import { PlusIcon } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { CODING_TOOL_IDS } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import { sendNotes, sendNotesToNewSession } from '../../lib/send-notes'
import { sessionState } from '../../lib/session-state'
import {
  focusAfterOverlay,
  orderedSessions,
  shownSessionName,
  useAppStore,
} from '../../store/app-store'
import type { BrowserTab } from '../../store/browser-store'
import { tabStrip } from '../../store/session-order'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { dropdownMenuParts } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import { AgentIcon } from '../provider-icon'
import { StateLight } from '../state-light'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/**
 * Send, with how many notes are pinned on a browser tab's page: its menu
 * lists the agents' sessions of the tab's row, in the order of their tabs,
 * with their lights, one of which is sent the notes (see `sendNotes`), and
 * after them New Session ▸, whose agents start a session beside the page
 * that is sent them once it is ready.
 */
export function SendNotesButton({ tab }: { tab: BrowserTab }) {
  const t = useMessages()
  const sessions = useAppStore(
    useShallow((state) =>
      orderedSessions(state).filter(
        (session) =>
          tabStrip(session) === tab.strip &&
          session.status !== 'exited' &&
          (CODING_TOOL_IDS as readonly string[]).includes(session.toolId),
      ),
    ),
  )
  const names = useAppStore(
    useShallow((state) => sessions.map((session) => shownSessionName(state, session))),
  )
  const startNew = (agentId: string) => void sendNotesToNewSession(tab.id, agentId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button size="sm" className="ms-1" disabled={tab.sending} />}
        data-testid="browser-send"
      >
        {t.browser.send}
        <span className="tabular-nums opacity-55">{tab.notes.length}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-60" finalFocus={focusAfterOverlay}>
        {sessions.map((session, index) => (
          <DropdownMenuItem
            key={session.id}
            onClick={() => void sendNotes(tab.id, session.id)}
            data-testid="browser-send-session"
            data-session-id={session.id}
          >
            <AgentIcon toolId={session.toolId} providerId={session.providerId} className="size-4" />
            <span className="min-w-0 flex-1 truncate">{names[index]}</span>
            <StateLight state={sessionState(session)} />
          </DropdownMenuItem>
        ))}
        {sessions.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="browser-send-new">
            <PlusIcon />
            {t.common.newSession}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-auto min-w-48">
            {tab.folder === null ? (
              <ChatAgentMenuEntries
                components={dropdownMenuParts}
                onSelect={startNew}
                testId="browser-send-agent"
                failure={t.common.couldNotStartSession}
              />
            ) : (
              <ProjectAgentMenuEntries
                components={dropdownMenuParts}
                projectRoot={tab.folder.projectRoot}
                onSelect={startNew}
                testId="browser-send-agent"
                failure={t.common.couldNotStartSession}
              />
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

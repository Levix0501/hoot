import type { ComponentProps, ReactElement, ReactNode } from 'react'
import type { CodingToolId } from '../../../shared/tools'
import { useAgentChoices } from '../../lib/agent-choices'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { AgentChoiceLabel } from '../chat-agent-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/**
 * A menu that picks one of the agents set up on the Agents page, or without
 * any, opens that page: as wide as `anchor`, or as the button that opens it,
 * `trigger`, which shows `children`.
 */
export function AgentMenu({
  agentId,
  onPick,
  offers = () => true,
  trigger,
  anchor,
  testId,
  children,
}: {
  /** The id of the agent picked; `null` without any. */
  agentId: string | null
  onPick(agentId: string): void
  /** Whether it offers the agents of a tool; those of every one by default. */
  offers?(harness: CodingToolId): boolean
  trigger: ReactElement
  /** The prefix of the items' test ids. */
  testId: string
  children: ReactNode
} & Pick<ComponentProps<typeof DropdownMenuContent>, 'anchor'>) {
  const t = useMessages()
  const agents = useAgentChoices()?.filter(({ harness }) => offers(harness)) ?? null
  const showSettings = useAppStore((state) => state.showSettings)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent anchor={anchor} className="[app-region:no-drag]">
        {agents === null ? (
          <DropdownMenuItem disabled data-testid={`${testId}s-checking`}>
            {t.common.checking}
          </DropdownMenuItem>
        ) : agents.length === 0 ? (
          <DropdownMenuItem onClick={() => showSettings('agents')} data-testid={`${testId}s-setup`}>
            {t.common.setUpAgent}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup value={agentId} onValueChange={(id) => onPick(String(id))}>
            {agents.map((agent) => (
              <DropdownMenuRadioItem
                key={agent.id}
                value={agent.id}
                closeOnClick
                className="gap-2"
                data-testid={`${testId}-option`}
                data-agent={agent.id}
              >
                <AgentChoiceLabel agent={agent} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

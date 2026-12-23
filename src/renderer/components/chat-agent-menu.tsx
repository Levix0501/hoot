import { type ComponentType, type ReactNode } from 'react'
import { setUpAgent, useAgentChoices, type AgentChoice } from '../lib/agent-choices'
import { useMessages } from '../lib/messages'
import { AgentTitleColumns } from './agent-title'
import { MarkedAgentIcon } from './provider-icon'

interface ItemProps {
  children?: ReactNode
  disabled?: boolean
  onClick?: () => void
  className?: string
  'data-testid'?: string
}

export interface ChatMenuComponents {
  Item: ComponentType<ItemProps>
}

/** An agent's icon and its title, as the menus list it. */
export function AgentChoiceLabel({ agent }: { agent: AgentChoice }) {
  return (
    <>
      <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className="size-4" />
      <AgentTitleColumns model={agent.model} effort={agent.effort} fallback={agent.name} />
    </>
  )
}

/**
 * The agent choices of the New chat menu: the agents that can start a chat,
 * each titled with the model it runs and its effort level. Without any, the
 * menu's only item opens the Agents page, where an agent can be set up. Until
 * the first detection has finished, the menu only says that the agents are
 * being checked for.
 */
export function ChatAgentMenuEntries({
  components,
  onSelect,
  /** The prefix of the items' test ids, which tells a chat's menu from a worktree's. */
  testId = 'chat-agent',
  /** What the menu says when no agent can start a session. */
  failure,
}: {
  components: ChatMenuComponents
  /** Called with the agent's id. */
  onSelect: (agentId: string) => void
  testId?: string
  failure?: string
}) {
  const t = useMessages()
  const agents = useAgentChoices()
  const { Item } = components

  if (agents === null) {
    return (
      <Item disabled data-testid={`${testId}s-checking`}>
        {t.common.checking}
      </Item>
    )
  }
  if (agents.length === 0) {
    return (
      <Item
        onClick={() => setUpAgent(failure ?? t.common.couldNotStartChat)}
        data-testid={`${testId}s-setup`}
      >
        {t.common.setUpAgent}
      </Item>
    )
  }
  return agents.map((agent) => (
    <Item key={agent.id} onClick={() => onSelect(agent.id)} data-testid={`${testId}-${agent.id}`}>
      <AgentChoiceLabel agent={agent} />
    </Item>
  ))
}

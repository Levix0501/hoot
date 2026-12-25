import { parseRemotePath } from '../../shared/remote'
import { getTool } from '../../shared/tools'
import { useRemoteAgentChoices } from '../lib/agent-choices'
import { useMessages } from '../lib/messages'
import { useAppStore } from '../store/app-store'
import { AgentChoiceLabel, ChatAgentMenuEntries } from './chat-agent-menu'
import type { MenuParts } from './menu-parts'
import { ToolIcon } from './tool-icon'

/**
 * The agents of another computer, which start sessions of its projects there,
 * as its own menus list them: each titled with the model it runs and its
 * effort level. Until that computer said which it has, the menu says it is
 * checking for them.
 */
export function RemoteAgentMenuEntries({
  components,
  computerId,
  onSelect,
  testId,
}: {
  components: MenuParts
  computerId: string
  /** Called with the agent's id. */
  onSelect: (agentId: string) => void
  testId: string
}) {
  const t = useMessages()
  const agents = useRemoteAgentChoices(computerId)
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
      <Item disabled data-testid={`${testId}s-none`}>
        {t.common.noAgents}
      </Item>
    )
  }
  return agents.map((agent) => (
    <Item key={agent.id} onClick={() => onSelect(agent.id)} data-testid={`${testId}-${agent.id}`}>
      <AgentChoiceLabel agent={agent} />
    </Item>
  ))
}

/**
 * The agents a menu about a project's folder or worktree offers: this
 * computer's (see `ChatAgentMenuEntries`), or for another computer's
 * project, that computer's, as its menus list them. `failure` is what the
 * menu says when no agent of this computer's can be chosen.
 */
export function ProjectAgentMenuEntries({
  components,
  projectRoot,
  onSelect,
  testId,
  failure,
}: {
  components: MenuParts
  projectRoot: string
  /** Called with the agent's id. */
  onSelect: (agentId: string) => void
  testId: string
  failure: string
}) {
  const remote = parseRemotePath(projectRoot)
  return remote === null ? (
    <ChatAgentMenuEntries
      components={components}
      onSelect={onSelect}
      testId={testId}
      failure={failure}
    />
  ) : (
    <RemoteAgentMenuEntries
      components={components}
      computerId={remote.computerId}
      onSelect={onSelect}
      testId={testId}
    />
  )
}

/**
 * What a menu that starts a session in a worktree, or for a `worktreePath`
 * of `null`, in the project's own folder, holds: the agents (see
 * `ProjectAgentMenuEntries`), choosing one of which starts a session of it
 * there; and after them Terminal, which starts a Terminal session there
 * instead, the user's default shell. Terminal can be chosen whatever the
 * agents are, also while they are being checked for. `testId` is the prefix
 * of the items' test ids.
 */
export function NewSessionMenuEntries({
  components,
  projectRoot,
  worktreePath,
  testId,
}: {
  components: MenuParts
  projectRoot: string
  worktreePath: string | null
  testId: string
}) {
  const t = useMessages()
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const newTerminalSession = useAppStore((state) => state.newTerminalSession)
  const { Item } = components

  return (
    <>
      <ProjectAgentMenuEntries
        components={components}
        projectRoot={projectRoot}
        onSelect={(agentId) => void newWorktreeSession(projectRoot, worktreePath, agentId)}
        testId={testId}
        failure={t.common.couldNotStartSession}
      />
      <Item
        onClick={() => newTerminalSession(projectRoot, worktreePath)}
        data-testid={`${testId}-terminal`}
      >
        <ToolIcon toolId="shell" />
        <span>{getTool('shell').label}</span>
      </Item>
    </>
  )
}

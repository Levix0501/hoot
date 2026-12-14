import { MonitorIcon } from 'lucide-react'
import { Fragment } from 'react'
import { parseRemotePath } from '../../shared/remote'
import { getTool } from '../../shared/tools'
import { useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { ChatAgentMenuEntries } from './chat-agent-menu'
import { useComputers } from './issues/use-issue-projects'
import type { MenuParts } from './menu-parts'
import { MarkedAgentIcon } from './provider-icon'
import { ToolIcon } from './tool-icon'
import { Badge } from './ui/badge'

/**
 * The agents of another computer, which start sessions of its projects there,
 * as its own menus list them: grouped by harness, each group apart from the
 * next by a line, with the one a session starts with when none is picked
 * marked Default. Until that computer said which it has, the menu says it is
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
  const agents = useRemoteStore(
    (state) => state.remote?.computers.find((computer) => computer.id === computerId)?.agents,
  )
  const { Item, Separator } = components
  if (agents === undefined || agents === null) {
    return (
      <Item disabled data-testid={`${testId}s-checking`}>
        Checking…
      </Item>
    )
  }
  if (agents.length === 0) {
    return (
      <Item disabled data-testid={`${testId}s-none`}>
        No agents
      </Item>
    )
  }
  return agents.map((agent, index) => (
    <Fragment key={agent.id}>
      {index > 0 && agents[index - 1]?.harness !== agent.harness && <Separator />}
      <Item onClick={() => onSelect(agent.id)} data-testid={`${testId}-${agent.id}`}>
        <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className="size-4" />
        <span className="truncate">{agent.name}</span>
        {agent.isDefault && (
          <Badge
            variant="secondary"
            className="ml-auto"
            data-testid={`${testId}-default-${agent.id}`}
          >
            Default
          </Badge>
        )}
      </Item>
    </Fragment>
  ))
}

/**
 * The agents a menu about a project's folder or worktree offers: this
 * computer's, as the New chat menu lists them, or for another computer's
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
 * What a New chat menu holds: this computer's agents, as
 * `ChatAgentMenuEntries` lists them, then, set apart by a line, one submenu
 * for each other computer added, named after it, with that computer's
 * agents, which start a chat there.
 */
export function NewChatMenuEntries({
  components,
  onSelect,
  testId = 'chat-agent',
}: {
  components: MenuParts
  /** Called with the agent's id, and for another computer's agent, with that computer's id. */
  onSelect: (agentId: string, computerId?: string) => void
  /** The prefix of the items' test ids. */
  testId?: string
}) {
  const computers = useComputers()
  const { Separator, Sub, SubTrigger, SubContent } = components
  return (
    <>
      <ChatAgentMenuEntries
        components={components}
        onSelect={(agentId) => onSelect(agentId)}
        testId={testId}
      />
      {computers.length > 0 && <Separator />}
      {computers.map((computer) => (
        <Sub key={computer.id}>
          <SubTrigger data-testid={`${testId}-computer-${computer.slot}`}>
            <MonitorIcon />
            <span className="truncate">{computer.name}</span>
          </SubTrigger>
          <SubContent className="w-auto min-w-48">
            <RemoteAgentMenuEntries
              components={components}
              computerId={computer.id}
              onSelect={(agentId) => onSelect(agentId, computer.id)}
              testId={`${testId}-computer-${computer.slot}-agent`}
            />
          </SubContent>
        </Sub>
      ))}
    </>
  )
}

/**
 * What a menu that starts a session in a worktree, or for a `worktreePath`
 * of `null`, in the project's own folder, holds: the agents, as the New chat
 * menu lists them, or for another computer's project, as that computer's
 * menus do, choosing one of which starts a session of it there; and
 * below them, set apart by a line, Terminal, which starts a Terminal session
 * there instead, the user's default shell. Terminal can be chosen whatever
 * the agents are, also while they are being checked for. `testId` is the
 * prefix of the items' test ids. `run` runs what an item starts, as a pane's
 * `+` has it start the session in the pane.
 */
export function NewSessionMenuEntries({
  components,
  projectRoot,
  worktreePath,
  testId,
  run = (start) => start(),
}: {
  components: MenuParts
  projectRoot: string
  worktreePath: string | null
  testId: string
  run?: (start: () => unknown) => void
}) {
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const newTerminalSession = useAppStore((state) => state.newTerminalSession)
  const { Item, Separator } = components

  const start = (agentId: string) =>
    run(() => newWorktreeSession(projectRoot, worktreePath, agentId))

  return (
    <>
      <ProjectAgentMenuEntries
        components={components}
        projectRoot={projectRoot}
        onSelect={start}
        testId={testId}
        failure="Could not start a session."
      />
      <Separator />
      <Item
        onClick={() => run(() => newTerminalSession(projectRoot, worktreePath))}
        data-testid={`${testId}-terminal`}
      >
        <ToolIcon toolId="shell" />
        <span>{getTool('shell').label}</span>
      </Item>
    </>
  )
}

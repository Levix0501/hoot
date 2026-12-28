import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import type { ComponentProps } from 'react'
import { flushSync } from 'react-dom'
import { queuedAgent } from '../../lib/agent-choices'
import { useMessages } from '../../lib/messages'
import { foldWorkGroup } from '../../store/tasks-view-store'
import { useWorkQueue, type QueuedAgent } from '../../store/work-queue-store'
import { ChatAgentMenuEntries, type ChatMenuComponents } from '../chat-agent-menu'
import { Icon } from '../icon'
import { dropdownMenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { flyToRow, rowOf } from './fly'

/**
 * Adds an issue to do to the queue for an agent, its row in the work list
 * gliding to where the queue has it. The keyboard goes to what `next` finds
 * then, as what had it is gone.
 */
export function queueIssue(
  issueId: number,
  agent: QueuedAgent,
  next: () => HTMLElement | null | undefined,
): void {
  flyToRow(rowOf(issueId), issueId, () => {
    flushSync(() => {
      foldWorkGroup('queued', false)
      useWorkQueue.getState().enqueue(issueId, agent)
    })
    next()?.focus({ preventScroll: true })
  })
}

/** The agents to queue an issue for, in a menu: a click on one calls `onPick`. */
export function QueueMenuEntries({
  components,
  onPick,
  testId,
}: {
  components: ChatMenuComponents
  onPick(agent: QueuedAgent): void
  /** The prefix of the agents' test ids. */
  testId: string
}) {
  const t = useMessages()
  return (
    <ChatAgentMenuEntries
      components={components}
      testId={testId}
      failure={t.tasks.couldNotQueue}
      onSelect={(agentId) => {
        const agent = queuedAgent(agentId)
        if (agent !== null) onPick(agent)
      }}
    />
  )
}

/** Add to queue: a button that opens the agents to queue an issue for. */
export function QueueMenu({
  onPick,
  size,
  align,
  disabled,
  className,
  testId,
}: {
  onPick(agent: QueuedAgent): void
  /** The test id of the button, and the prefix of the agents'. */
  testId: string
} & Pick<ComponentProps<typeof Button>, 'size' | 'disabled' | 'className'> &
  Pick<ComponentProps<typeof DropdownMenuContent>, 'align'>) {
  const t = useMessages()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size={size}
            disabled={disabled}
            className={className}
            data-testid={testId}
          />
        }
      >
        {t.tasks.addToQueue}
        <Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-auto min-w-52 [app-region:no-drag]">
        <QueueMenuEntries
          components={dropdownMenuParts}
          onPick={onPick}
          testId={`${testId}-agent`}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

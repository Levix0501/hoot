import { ArrowDown01Icon, BotIcon, StopIcon } from '@hugeicons/core-free-icons'
import { useEffect, useRef } from 'react'
import { agentTitleText } from '../../../shared/agent-models'
import { namingAgent } from '../../../shared/chats'
import { writesIssues } from '../../../shared/tools'
import { usePickedAgent } from '../../lib/agent-choices'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { draftOn, useNewTask } from '../../store/new-task-store'
import { canName } from '../../store/task-draft'
import { Icon } from '../icon'
import { MarkedAgentIcon } from '../provider-icon'
import { Button } from '../ui/button'
import { AgentMenu } from './agent-menu'
import { ROW } from './new-task-rows'

/**
 * What has an agent name the task on the page of the project `pageId` by
 * what was written (`onGenerate`), the agent's icon on it, and stops the agent
 * while it does; and at the end of its row, what picks the agent.
 */
export function GenerateButton({ pageId, onGenerate }: { pageId: number; onGenerate(): void }) {
  const t = useMessages()
  const agent = usePickedAgent(
    useNewTask((state) => state.namer),
    namingAgent,
  )
  const naming = useNewTask((state) => state.naming[pageId] !== undefined)
  const nameable = useNewTask((state) => canName(draftOn(state, pageId)))
  // OpenCode starts as the page shows, so that the first task need not wait
  // for it to; the other agents start with each task.
  const harness = agent?.harness
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (harness === 'opencode') api.warmIssueNaming()
  }, [harness])
  return (
    <div ref={row} className="flex *:focus-visible:relative *:focus-visible:z-10">
      <Button
        variant="ghost"
        className={cn(ROW, 'min-w-0 flex-1')}
        disabled={!naming && (!nameable || agent === undefined)}
        onClick={() => (naming ? useNewTask.getState().stopNaming(pageId) : onGenerate())}
        data-testid={naming ? 'new-task-stop' : 'new-task-generate'}
        data-agent={agent?.id ?? ''}
      >
        {naming ? (
          // In the room of the agent's icon, so that nothing in the row moves.
          <Icon icon={StopIcon} className="size-4 fill-current p-0.5" />
        ) : agent ? (
          <MarkedAgentIcon harness={agent.harness} mark={agent.mark} className="size-4" />
        ) : (
          <Icon icon={BotIcon} />
        )}
        <span className="truncate">{naming ? t.tasks.stop : t.tasks.generate}</span>
      </Button>
      <AgentMenu
        agentId={agent?.id ?? null}
        onPick={(id) => useNewTask.getState().setNamer(id)}
        offers={writesIssues}
        anchor={row}
        trigger={
          <Button
            variant="ghost"
            size="icon"
            // Its chevron is under those of the rows above.
            className="w-8.5"
            disabled={naming}
            aria-label={
              agent ? t.common.agentIs(agentTitleText(agent, agent.name)) : t.common.agent
            }
            data-testid="new-task-agent"
          />
        }
        testId="new-task-agent"
      >
        <Icon icon={ArrowDown01Icon} className="size-3.5 text-muted-foreground opacity-50" />
      </AgentMenu>
    </div>
  )
}

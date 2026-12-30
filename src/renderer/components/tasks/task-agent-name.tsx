import { getTool } from '../../../shared/tools'
import { useAgentTitle } from '../../lib/agent-title'
import { useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { AgentTitleInline } from '../agent-title'
import { AgentIcon } from '../provider-icon'

/**
 * A task's agent by its icon and the model it runs, or while that is not
 * known, its name; with the effort level the agent is set to, but not where
 * it is `brief`, nor once its session went on with another model.
 */
export function TaskAgentName({ item, brief = false }: { item: WorkItem; brief?: boolean }) {
  const { agent, queued } = item
  const listed = useAppStore((state) =>
    state.providers?.agents.find((each) => each.id === agent?.id),
  )
  const titleOf = useAgentTitle()
  if (agent === null) return null
  // In the queue, it starts as it is set now; its session keeps the harness and the provider it began on.
  const toolId = (queued && listed?.harness) ?? agent.toolId
  const providerId = (queued && listed?.providerId) ?? agent.providerId
  const set =
    listed?.harness === toolId && listed.providerId === providerId ? titleOf(listed) : null
  const model = agent.model ?? set?.model ?? null
  return (
    <>
      <AgentIcon toolId={toolId} providerId={providerId} className="size-3.5 shrink-0" />
      <AgentTitleInline
        model={model}
        effort={!brief && set !== null && set.model === model ? set.effort : null}
        fallback={queued?.agent.name ?? getTool(toolId).label}
      />
    </>
  )
}

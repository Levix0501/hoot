import {
  closestCenter,
  DndContext,
  useSensor,
  useSensors,
  type Active,
  type Over,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  DragDropVerticalIcon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'
import { chatAgent } from '../../../shared/chats'
import { agentName, type Agent } from '../../../shared/providers'
import { toolStatus } from '../../../shared/tool-status'
import { getCodingTool } from '../../../shared/tools'
import { amongLines } from '../../lib/among-lines'
import { dragAccessibility } from '../../lib/drag-accessibility'
import { DragSensor, KeySensor } from '../../lib/drag-sensor'
import { useHarnesses } from '../../lib/harnesses'
import { useMessages } from '../../lib/messages'
import { useAgentStart } from '../../lib/model-sources'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { openForm } from '../../store/form-store'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { PickAgain } from './model-field'
import { SettingsCard, SettingsColumn, SettingsSwitch } from './settings-column'

/** Where an agent starts: the provider, the model of it and the effort level; or what keeps it from that. */
function AgentStart({ agent }: { agent: Agent }) {
  const t = useMessages()
  const { provider, model, effort, note } = useAgentStart(agent)
  const { minimumVersion } = getCodingTool(agent.harness)
  const outdated = useAppStore(
    ({ tools }) => toolStatus(tools, getCodingTool(agent.harness)) === 'outdated',
  )
  if (outdated)
    return <span className="truncate">{t.settings.agents.needsVersion(minimumVersion)}</span>
  if (provider === undefined || note === 'provider') return <PickAgain />
  return (
    <>
      {/* The model gives way first. */}
      <span className="max-w-1/2 shrink-0 truncate" data-user-text="">
        {provider.name}
      </span>
      {note === 'signed-out' ? (
        <>
          <Dot />
          <span className="truncate">{t.settings.agent.notSignedIn}</span>
        </>
      ) : (
        <>
          {model !== null && (
            <>
              <Dot />
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1',
                  note === 'model' && 'text-destructive',
                )}
              >
                {note === 'model' && <Icon icon={AlertCircleIcon} className="size-3.5 shrink-0" />}
                <span className="truncate font-mono text-[0.92em]">{model}</span>
              </span>
            </>
          )}
          {effort !== null && (
            <>
              <Dot />
              <span className="shrink-0 font-mono text-[0.92em]">{effort}</span>
            </>
          )}
        </>
      )}
    </>
  )
}

const Dot = () => <span className="shrink-0 opacity-50">·</span>

/**
 * An agent's row: its name over where it starts. A press opens it, its switch
 * takes it out of the lists of agents and puts it back, and its handle moves it
 * among the others, by the pointer or by keys.
 */
function AgentRow({
  agent,
  name,
  installed,
  isDefault,
  isNew,
}: {
  agent: Agent
  name: string
  /** Whether its harness is. */
  installed: boolean
  /** Whether new sessions start with it. */
  isDefault: boolean
  /** Whether it was just made: it comes into sight. */
  isNew: boolean
}) {
  const t = useMessages()
  const changeAgent = useAppStore((state) => state.changeAgent)
  const {
    attributes,
    listeners,
    node,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: agent.id, attributes: { roleDescription: t.common.dragging.role } })
  useEffect(() => {
    if (isNew) node.current?.scrollIntoView({ block: 'nearest' })
  }, [isNew, node])
  const usable = installed && agent.enabled
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group/row relative flex min-h-15 items-center gap-3 bg-card pr-3 pl-1.5 hover:bg-[color-mix(in_srgb,var(--muted)_40%,var(--card))]',
        isDragging && 'z-1 shadow-md',
      )}
      data-testid={`agent-${agent.id}`}
    >
      <span
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t.settings.agents.reorder(name)}
        className="z-1 -mr-1.5 flex h-9 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground/45 outline-none group-hover/row:text-muted-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        data-testid={`agent-handle-${agent.id}`}
      >
        <Icon icon={DragDropVerticalIcon} className="size-4" />
      </span>
      <ToolIcon toolId={agent.harness} className={cn('size-5 shrink-0', !usable && 'opacity-50')} />
      <button
        type="button"
        onClick={() => openForm({ kind: 'agent', id: agent.id })}
        // All of the row is it, but for its handle and its switch.
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 py-2.5 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        data-testid={`agent-open-${agent.id}`}
      >
        <span className="flex max-w-full items-center gap-2">
          <span
            className={cn('truncate text-sm font-medium', !usable && 'text-muted-foreground')}
            data-user-text=""
          >
            {name}
          </span>
          {isDefault && (
            <Badge variant="secondary" data-testid="agent-default">
              {t.settings.agents.default}
            </Badge>
          )}
        </span>
        <span
          className={cn(
            'flex w-full min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
            !usable && 'opacity-60',
          )}
        >
          <AgentStart agent={agent} />
        </span>
      </button>
      {installed ? (
        <Switch
          checked={agent.enabled}
          onCheckedChange={(enabled) => changeAgent(agent.id, { enabled })}
          aria-label={t.settings.agent.use}
          className="z-1"
          data-testid={`agent-switch-${agent.id}`}
        />
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground">
          {t.settings.agent.notInstalled}
        </span>
      )}
      <Icon icon={ArrowRight01Icon} className="size-4 shrink-0 text-muted-foreground" />
    </div>
  )
}

/** The agents, in the order every list of them has, which dragging a row changes. */
function AgentList({ agents, made }: { agents: Agent[]; made: string | null }) {
  const t = useMessages()
  const { installed } = useHarnesses()
  const moveAgent = useAppStore((state) => state.moveAgent)
  const providers = useAppStore((state) => state.providers)
  const defaultId = useAppStore((state) => chatAgent(state.tools, state.providers)?.id)
  const nameOf = (agent: Agent) => (providers === null ? '' : agentName(agent, providers))
  const nameById = ({ id }: Active | Over) => {
    const agent = agents.find((candidate) => candidate.id === id)
    return agent === undefined ? undefined : nameOf(agent)
  }
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(
    useSensor(DragSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeySensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[amongLines]}
      accessibility={dragAccessibility(t, nameById)}
      onDragEnd={({ active, over }) => {
        if (over !== null) moveAgent(String(active.id), String(over.id))
      }}
    >
      <SortableContext items={agents} strategy={verticalListSortingStrategy}>
        <SettingsCard testId="agents-list">
          {agents.map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              name={nameOf(agent)}
              installed={installed.some(({ id }) => id === agent.harness)}
              isDefault={agent.id === defaultId}
              isNew={agent.id === made}
            />
          ))}
        </SettingsCard>
      </SortableContext>
    </DndContext>
  )
}

/**
 * The settings' Agents page: the agents, of which the first one that can be
 * used is the default, or while no harness is installed, a way to where one is;
 * and the YOLO mode switch.
 */
export function AgentsPage() {
  const t = useMessages()
  const agents = useAppStore((state) => state.providers?.agents) ?? []
  const launchSettings = useAppStore((state) => state.launchSettings)
  const enterAgentsPage = useAppStore((state) => state.enterAgentsPage)
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  const setYoloMode = useAppStore((state) => state.setYoloMode)
  const { installed } = useHarnesses()
  /** The agent made last, by its id. */
  const [made, setMade] = useState<string | null>(null)
  useEffect(() => {
    enterAgentsPage()
  }, [enterAgentsPage])
  return (
    <SettingsColumn
      title={t.settings.nav.agents}
      testId="agents-page"
      action={
        installed.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => openForm({ kind: 'agent', id: null, onMade: setMade })}
            data-testid="new-agent"
          >
            <Icon icon={PlusSignIcon} />
            {t.settings.agents.new}
          </Button>
        )
      }
    >
      {installed.length === 0 && (
        <SettingsCard>
          <button
            type="button"
            onClick={() => selectSection('harnesses')}
            className="flex h-13 cursor-pointer items-center gap-3 px-4 text-left text-sm font-medium outline-none hover:bg-muted/40 focus-visible:bg-muted/40"
            data-testid="install-harness"
          >
            <span className="min-w-0 flex-1 truncate">{t.settings.agents.installHarness}</span>
            <Icon icon={ArrowRight01Icon} className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </SettingsCard>
      )}
      {agents.length > 0 && <AgentList agents={agents} made={made} />}
      <SettingsCard>
        <SettingsSwitch
          checked={launchSettings?.yoloMode ?? true}
          onCheckedChange={setYoloMode}
          disabled={launchSettings === null}
          testId="yolo-mode"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span>{t.settings.agents.yolo}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {t.settings.agents.yoloNote}
            </span>
          </span>
        </SettingsSwitch>
      </SettingsCard>
    </SettingsColumn>
  )
}

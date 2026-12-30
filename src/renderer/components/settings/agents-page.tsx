import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DraggableAttributes,
  type DragEndEvent,
  type Modifier,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { DragDropVerticalIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { belowMinimumVersion, type AgentState } from '../../../shared/agents'
import { canDeleteAgent } from '../../../shared/providers'
import { getCodingTool, reorderHarnesses, type CodingToolId } from '../../../shared/tools'
import { dragAccessibility } from '../../lib/drag-accessibility'
import { useHarnesses } from '../../lib/harnesses'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { ToolIcon } from '../tool-icon'
import {
  DefaultAgentPicker,
  DormantAgentItem,
  DraggedHarnessAgents,
  HarnessAgents,
} from './agent-items'
import { Switch } from '../ui/switch'
import { SettingsPageFrame } from './settings-frame'

/** The name of a harness dragged, or dragged over. */
const harnessName = ({ id }: { id: UniqueIdentifier }) => getCodingTool(id as CodingToolId).label

/** Keeps a dragged harness moving vertically along the list. */
const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 })

/** Drag activator props attached to a harness row's leading handle and header area. */
interface HarnessDragHandle {
  ref: (node: HTMLElement | null) => void
  attributes: DraggableAttributes
  listeners: ReturnType<typeof useSortable>['listeners']
  /** Whether the harness can currently be dragged to reorder. */
  draggable: boolean
}

/**
 * An installed harness, over its agents (see `HarnessAgents`), which it is
 * dragged with where there is another to change places with; and below it, that
 * Hoot needs a newer version, where it does.
 */
function HarnessHeading({
  harness,
  showHandle,
  drag,
}: {
  harness: AgentState
  /** Whether to show a drag handle at its start. */
  showHandle: boolean
  /** What drags it; `null` on the copy that is being dragged. */
  drag: HarnessDragHandle | null
}) {
  const t = useMessages()
  const { id } = harness
  const { label, minimumVersion } = getCodingTool(id)
  const version = harness.installation?.version ?? null
  const draggable = drag?.draggable ?? false
  return (
    <div className={cn('flex flex-col gap-2.5 py-3 pr-4', showHandle ? 'pl-3' : 'pl-4')}>
      <div
        ref={draggable ? drag?.ref : undefined}
        {...(draggable ? drag?.attributes : undefined)}
        {...(draggable ? drag?.listeners : undefined)}
        aria-label={draggable ? t.settings.agents.reorder(label) : undefined}
        className={cn(
          'group/drag -my-3 flex min-h-13 min-w-0 items-center outline-none focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50',
          draggable && 'cursor-grab touch-none select-none',
        )}
        data-testid={showHandle && drag !== null ? `agent-drag-${id}` : undefined}
      >
        {showHandle && (
          <Icon
            icon={DragDropVerticalIcon}
            aria-hidden
            className={cn(
              'mr-1 size-4 shrink-0 text-muted-foreground',
              drag !== null && 'text-muted-foreground/45 transition-colors',
              draggable && 'group-hover/drag:text-muted-foreground',
            )}
          />
        )}
        <ToolIcon toolId={id} className="mr-3 size-5 shrink-0" />
        <span className="truncate text-sm font-medium">{label}</span>
      </div>
      {version !== null && belowMinimumVersion(id, version) && (
        <p
          className={cn(
            'text-xs text-muted-foreground',
            showHandle ? '@sm/page:pl-13' : '@sm/page:pl-8',
          )}
          data-testid={`agent-note-${id}`}
        >
          {t.settings.agents.needsVersion(minimumVersion)}
        </p>
      )}
    </div>
  )
}

/**
 * One installed harness and its agents, draggable by the harness's heading
 * to change the order of harnesses.
 */
function SortableHarnessGroup({
  harness,
  showHandle,
  draggable,
}: {
  harness: AgentState
  showHandle: boolean
  draggable: boolean
}) {
  const t = useMessages()
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: harness.id,
    disabled: !draggable,
    attributes: { roleDescription: t.common.dragging.role },
  })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('bg-background', isDragging && 'opacity-0')}
      data-testid={`agent-group-${harness.id}`}
    >
      <HarnessHeading
        harness={harness}
        showHandle={showHandle}
        drag={{ ref: setActivatorNodeRef, attributes, listeners, draggable }}
      />
      <HarnessAgents harness={harness.id} state={harness} indented={showHandle} />
    </div>
  )
}

/** The floating copy of a harness and its agents shown while the harness is dragged. */
function DraggedHarness({ harness }: { harness: AgentState }) {
  return (
    <div
      className="@container/page pointer-events-none cursor-grabbing overflow-hidden rounded-xl border bg-background shadow-md ring-1 ring-foreground/5"
      data-testid="agent-group-dragged"
    >
      <HarnessHeading harness={harness} showHandle drag={null} />
      <DraggedHarnessAgents harness={harness.id} state={harness} />
    </div>
  )
}

/**
 * The agents the user made for a harness that is not installed, which wait for
 * it, and which can be deleted; nothing where there are none.
 */
function WaitingAgents({ harness }: { harness: CodingToolId }) {
  const t = useMessages()
  const all = useAppStore((state) => state.providers?.agents) ?? []
  const agents = all.filter((agent) => agent.harness === harness && canDeleteAgent(agent, all))
  if (agents.length === 0) return null
  return (
    <div className="flex flex-col pb-1" data-testid={`agent-group-${harness}`}>
      <div className="flex min-h-13 items-center gap-3 px-4 text-muted-foreground">
        <ToolIcon toolId={harness} className="size-5 shrink-0 opacity-50" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {getCodingTool(harness).label}
        </span>
        <span className="shrink-0 text-xs">{t.settings.harnesses.notInstalled}</span>
      </div>
      {agents.map((agent) => (
        <DormantAgentItem key={agent.id} agent={agent} />
      ))}
    </div>
  )
}

/**
 * The settings' Agents page: the default agent and the YOLO mode switch, and
 * the installed harnesses, each with its agents and the command each new
 * session of theirs runs, or while none is, a way to where one is installed.
 */
export function AgentsPage() {
  const t = useMessages()
  const agents = useAppStore((state) => state.agents)
  const launchSettings = useAppStore((state) => state.launchSettings)
  const enterAgentsPage = useAppStore((state) => state.enterAgentsPage)
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  const setYoloMode = useAppStore((state) => state.setYoloMode)
  const setHarnessOrder = useAppStore((state) => state.setHarnessOrder)
  const { installed, notInstalled } = useHarnesses()
  const [dragged, setDragged] = useState<CodingToolId | null>(null)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  useEffect(() => {
    enterAgentsPage()
  }, [enterAgentsPage])

  const installedIds = installed.map((harness) => harness.id)
  const showHandles = installed.length > 1
  const canReorder = showHandles && agents !== null && launchSettings !== null
  const draggedHarness = installed.find((harness) => harness.id === dragged)

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null)
    if (over === null || active.id === over.id) return
    const from = installedIds.indexOf(active.id as CodingToolId)
    const to = installedIds.indexOf(over.id as CodingToolId)
    if (from === -1 || to === -1) return
    setHarnessOrder(
      reorderHarnesses(launchSettings?.harnessOrder ?? [], arrayMove(installedIds, from, to)),
    )
  }
  const yoloMode = launchSettings?.yoloMode ?? true

  return (
    <SettingsPageFrame title={t.settings.nav.agents} testId="agents-page">
      <div className="flex flex-col divide-y rounded-xl border">
        <div className="flex items-center gap-4 px-4 py-3">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-medium" id="default-agent-label">
              {t.settings.agents.defaultAgent}
            </span>
            <span className="text-xs text-muted-foreground">{t.settings.agents.defaultNote}</span>
          </span>
          <DefaultAgentPicker />
        </div>
        <label className="flex items-center gap-4 px-4 py-3 not-has-data-disabled:cursor-pointer">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-medium" id="yolo-mode-label">
              {t.settings.agents.yolo}
            </span>
            <span className="text-xs text-muted-foreground">{t.settings.agents.yoloNote}</span>
          </span>
          <Switch
            checked={yoloMode}
            onCheckedChange={setYoloMode}
            disabled={launchSettings === null}
            aria-labelledby="yolo-mode-label"
            data-testid="yolo-mode"
          />
        </label>
      </div>

      <div
        className="flex flex-col divide-y overflow-hidden rounded-xl border"
        data-testid="agents-list"
      >
        {installed.length === 0 ? (
          <button
            type="button"
            onClick={() => selectSection('harnesses')}
            className="flex h-13 items-center gap-3 px-4 text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
            data-testid="install-harness"
          >
            <Icon icon={PlusSignIcon} className="size-4" />
            {t.settings.agents.installHarness}
          </button>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragStart={({ active }) => setDragged(active.id as CodingToolId)}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragged(null)}
            accessibility={dragAccessibility(t, harnessName)}
          >
            <SortableContext items={installedIds} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col divide-y">
                {installed.map((harness) => (
                  <SortableHarnessGroup
                    key={harness.id}
                    harness={harness}
                    showHandle={showHandles}
                    draggable={canReorder}
                  />
                ))}
              </div>
            </SortableContext>
            {createPortal(
              <>
                {/*
                  While a harness is dragged, the pointer shows a grab
                  wherever it is, and no part of the window drags the window.
                */}
                {dragged !== null && (
                  <div className="fixed inset-0 z-[998] cursor-grabbing [app-region:no-drag]" />
                )}
                <DragOverlay zIndex={999}>
                  {draggedHarness && <DraggedHarness harness={draggedHarness} />}
                </DragOverlay>
              </>,
              document.body,
            )}
          </DndContext>
        )}
        {notInstalled.map((harness) => (
          <WaitingAgents key={harness.id} harness={harness.id} />
        ))}
      </div>
    </SettingsPageFrame>
  )
}

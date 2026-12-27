import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { WorkItem, WorkSections } from '../../../src/renderer/store/work-items'
import type { IssuePriority, IssueStatus } from '../../../src/shared/issues'
import { agentTitle, type Agent, type RemoteProject } from '../remote/host'
import { openTask, startTask } from '../state/task-actions'
import { AgentIcon } from './agent-icon'
import { chooseAgent, chooseProject, choosePriority } from './choose'
import { Icon, type IconName } from './icon'
import { useMessages } from './messages'
import { Spinner } from './spinner'
import { StateLight } from './state-light'
import { useColors, type Colors } from './theme'

/** A computer's tasks, and what writes them, as the phone shows them. */

const PRIORITY_ICONS: Record<IssuePriority, IconName> = {
  0: 'ellipsis',
  1: 'square-alert',
  2: 'signal-high',
  3: 'signal-medium',
  4: 'signal-low',
}

/** The icon of a priority, as the desktop draws it: bars for low to high, a warning for urgent, dots for none. */
export function PriorityIcon({
  priority,
  size = 14,
  colors,
}: {
  priority: IssuePriority
  size?: number
  colors: Colors
}) {
  const color = priority === 1 ? '#f97316' : priority === 0 ? colors.muted : colors.foreground
  return (
    <Icon
      name={PRIORITY_ICONS[priority]}
      size={size}
      color={color}
      strokeWidth={priority === 0 ? 2 : 2.4}
    />
  )
}

/** The icon of a status, in its color, as the desktop draws it. */
export function StatusIcon({
  status,
  size = 14,
  colors,
}: {
  status: IssueStatus
  size?: number
  colors: Colors
}) {
  switch (status) {
    case 'todo':
      return <Icon name="circle" size={size} color={colors.muted} />
    case 'in_progress':
      return <Icon name="circle" size={size} color="#f59e0b" fill="#f59e0b" />
    case 'done':
      return (
        <Icon
          name="circle-check"
          size={size}
          color={colors.scheme === 'dark' ? '#818cf8' : '#6366f1'}
        />
      )
    case 'canceled':
      return <Icon name="circle-x" size={size} color={colors.muted} />
  }
}

const PAD = 16
const GAP = 10

/** What a task's row ends with: the queue's start, done's check, or its agent's light. */
function RowEnd({
  computerId,
  item,
  sending,
  colors,
}: {
  computerId: string
  item: WorkItem
  sending: boolean
  colors: Colors
}) {
  if (item.stage === 'queued') {
    if (sending) return <Spinner size={14} color={colors.muted} />
    return (
      <Pressable
        hitSlop={10}
        onPress={() => void startTask(computerId, item.issue.id, { show: false })}
        style={({ pressed }) => [
          styles.start,
          { backgroundColor: pressed ? colors.border : colors.field },
        ]}
      >
        <Icon name="play" size={11} color={colors.foreground} fill={colors.foreground} />
      </Pressable>
    )
  }
  if (item.stage === 'done') return <Icon name="check" size={15} color={colors.muted} />
  return item.state === null ? null : <StateLight state={item.state} />
}

/** A task: its agent, its title, and under it its project; at its end, its light. */
export function TaskRow({
  computerId,
  item,
  sending,
  onLongPress,
}: {
  computerId: string
  item: WorkItem
  sending: boolean
  onLongPress?: () => void
}) {
  const colors = useColors()
  const done = item.stage === 'done'
  return (
    <Pressable
      onPress={() => openTask(computerId, item)}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.accent }]}
    >
      <View style={styles.iconRoom}>
        {item.agent !== null && (
          <AgentIcon toolId={item.agent.toolId} dim={item.stage === 'queued'} />
        )}
      </View>
      <View style={styles.text}>
        <Text
          numberOfLines={1}
          style={[styles.title, { color: done ? colors.muted : colors.foreground }]}
        >
          {item.issue.title}
        </Text>
        <View style={styles.sub}>
          {item.stage === 'queued' && item.issue.priority !== 0 && (
            <PriorityIcon priority={item.issue.priority} size={12} colors={colors} />
          )}
          <Text numberOfLines={1} style={[styles.line, { color: colors.muted }]}>
            {item.project?.name}
          </Text>
        </View>
      </View>
      <View style={styles.endRoom}>
        <RowEnd computerId={computerId} item={item} sending={sending} colors={colors} />
      </View>
    </Pressable>
  )
}

/** How many done tasks the list shows, the latest first. */
const DONE_SHOWN = 5

/**
 * The tasks handed to an agent, by whose move it is, and the latest done, the
 * parts apart by space alone; a long press on a queued one is
 * `onLongPressQueued`.
 */
export function TaskList({
  computerId,
  sections,
  sending,
  onLongPressQueued,
}: {
  computerId: string
  sections: WorkSections
  sending: readonly number[]
  onLongPressQueued(item: WorkItem): void
}) {
  // A row says its task's project, which one may not have.
  const done = sections.completed
    .filter((item) => item.stage === 'done' && item.issue.projectId !== null)
    .slice(0, DONE_SHOWN)
  const parts = [sections.needsYou, sections.working, sections.queued, done].filter(
    (part) => part.length > 0,
  )
  return (
    <View>
      {parts.map((part, index) => (
        <View key={part[0]!.stage} style={index > 0 && styles.partGap}>
          {part.map((item) => (
            <TaskRow
              key={item.issue.id}
              computerId={computerId}
              item={item}
              sending={sending.includes(item.issue.id)}
              onLongPress={item.stage === 'queued' ? () => onLongPressQueued(item) : undefined}
            />
          ))}
        </View>
      ))}
    </View>
  )
}

/** A chip of an issue's properties, which a tap changes. */
export function Chip({
  icon,
  label,
  onPress,
}: {
  icon?: ReactNode
  label: string
  onPress?: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      disabled={onPress === undefined}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: colors.border, backgroundColor: pressed ? colors.accent : 'transparent' },
      ]}
    >
      {icon}
      <Text numberOfLines={1} style={[styles.chipText, { color: colors.foreground }]}>
        {label}
      </Text>
    </Pressable>
  )
}

export function PriorityChip({
  priority,
  onChange,
}: {
  priority: IssuePriority
  onChange(priority: IssuePriority): void
}) {
  const t = useMessages()
  const colors = useColors()
  return (
    <Chip
      icon={<PriorityIcon priority={priority} size={13} colors={colors} />}
      label={priority === 0 ? t.issues.priority : t.issues.priorities[priority]}
      onPress={() => choosePriority(onChange)}
    />
  )
}

export function ProjectChip({
  projects,
  projectId,
  onChange,
}: {
  projects: readonly RemoteProject[]
  projectId: number | null
  onChange(project: RemoteProject): void
}) {
  const t = useMessages()
  const colors = useColors()
  const project = projects.find((candidate) => candidate.id === projectId)
  return (
    <Chip
      icon={<Icon name="folder" size={13} color={colors.muted} />}
      label={project?.name ?? t.common.project}
      onPress={() => chooseProject(projects, onChange)}
    />
  )
}

export function AgentChip({
  agents,
  agent,
  onChange,
}: {
  agents: readonly Agent[]
  agent: { id: string; name: string; harness: Agent['harness'] }
  onChange(agent: Agent): void
}) {
  const listed = agents.find((candidate) => candidate.id === agent.id)
  return (
    <Chip
      icon={<AgentIcon toolId={agent.harness} size={13} />}
      label={listed === undefined ? agent.name : agentTitle(listed)}
      onPress={() => chooseAgent(agents, onChange)}
    />
  )
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  wide = false,
  icon,
}: {
  label: string
  onPress(): void
  disabled?: boolean
  wide?: boolean
  icon?: ReactNode
}) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.primary,
        wide && styles.wide,
        { backgroundColor: colors.foreground, opacity: disabled ? 0.35 : pressed ? 0.8 : 1 },
      ]}
    >
      {icon}
      <Text style={[styles.primaryText, { color: colors.background }]}>{label}</Text>
    </Pressable>
  )
}

/**
 * The box the agent that writes issues is told what needs doing in; while
 * the agent works, its button stops it.
 */
export function Composer({
  onSend,
  working,
  onStop,
  autoFocus = false,
}: {
  onSend(text: string): void
  working: boolean
  onStop(): void
  autoFocus?: boolean
}) {
  const t = useMessages()
  const colors = useColors()
  const [text, setText] = useState('')
  const empty = text.trim() === ''
  const send = () => {
    if (empty || working) return
    onSend(text)
    setText('')
  }
  return (
    <View
      style={[styles.composer, { borderColor: colors.border, backgroundColor: colors.background }]}
    >
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={t.tasks.whatNeedsDoing}
        placeholderTextColor={colors.faint}
        multiline
        autoFocus={autoFocus}
        style={[styles.composerInput, { color: colors.foreground }]}
      />
      {working ? (
        <Pressable
          onPress={onStop}
          hitSlop={8}
          style={[styles.send, { backgroundColor: colors.foreground }]}
        >
          <Icon name="square" size={11} color={colors.background} fill={colors.background} />
        </Pressable>
      ) : (
        <Pressable
          onPress={send}
          disabled={empty}
          hitSlop={8}
          style={[styles.send, { backgroundColor: colors.foreground, opacity: empty ? 0.25 : 1 }]}
        >
          <Icon name="arrow-up" size={16} color={colors.background} strokeWidth={2.6} />
        </Pressable>
      )}
    </View>
  )
}

/** A box like the composer, which opens the page of the agent that writes issues. */
export function ComposerLauncher({ onPress }: { onPress(): void }) {
  const t = useMessages()
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.launcher,
        {
          borderColor: colors.border,
          backgroundColor: pressed ? colors.accent : colors.background,
        },
      ]}
    >
      <Text style={[styles.launcherText, { color: colors.faint }]}>{t.tasks.whatNeedsDoing}</Text>
      <View style={[styles.send, { backgroundColor: colors.foreground, opacity: 0.25 }]}>
        <Icon name="arrow-up" size={16} color={colors.background} strokeWidth={2.6} />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: GAP,
    paddingHorizontal: PAD,
    paddingVertical: 9,
  },
  iconRoom: { width: 18, height: 20, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, lineHeight: 20 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, minWidth: 0 },
  line: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  endRoom: { minWidth: 14, height: 20, alignItems: 'center', justifyContent: 'center' },
  start: {
    width: 26,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -1,
  },
  partGap: { marginTop: 14 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 200,
  },
  chipText: { fontSize: 13, flexShrink: 1 },
  primary: {
    flexDirection: 'row',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wide: { height: 46, borderRadius: 12 },
  primaryText: { fontSize: 14, fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginHorizontal: 12,
    paddingLeft: 14,
    paddingRight: 7,
    paddingVertical: 7,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  composerInput: {
    flex: 1,
    fontSize: 16,
    minHeight: 30,
    maxHeight: 140,
    paddingTop: 6,
    paddingBottom: 6,
  },
  send: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launcher: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    paddingLeft: 14,
    paddingRight: 7,
    height: 46,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
  },
  launcherText: { flex: 1, fontSize: 16 },
})

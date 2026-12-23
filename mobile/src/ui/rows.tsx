import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { sessionsSummary, type SessionState } from '../../../src/renderer/lib/session-state'
import { sessionName } from '../../../src/shared/session'
import {
  closedSessionsIn,
  nameOf,
  openSessionsIn,
  stateOf,
  whereOf,
  type ListRow,
  type Place,
} from '../state/selectors'
import type { ComputerView, SessionView } from '../state/store'
import { AgentIcon } from './agent-icon'
import { Icon, type IconName } from './icon'
import { useMessages } from './messages'
import { StateLight } from './state-light'
import { useColors } from './theme'

/** A row of a list: a name, and at its end, its light, if any. */
export function Row({
  name,
  state = null,
  icon,
  lead,
  detail,
  onPress,
  onLongPress,
  trailing,
}: {
  name: string
  state?: SessionState | null
  icon?: IconName
  /** What the row starts with instead of an icon. */
  lead?: ReactNode
  detail?: string
  onPress?: () => void
  onLongPress?: () => void
  trailing?: ReactNode
}) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.accent }]}
    >
      {icon && <Icon name={icon} size={16} color={colors.muted} />}
      {lead}
      <View style={styles.text}>
        <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
          {name}
        </Text>
        {detail !== undefined && (
          <Text numberOfLines={1} style={[styles.detail, { color: colors.muted }]}>
            {detail}
          </Text>
        )}
      </View>
      {state !== null && <StateLight state={state} />}
      {trailing}
    </Pressable>
  )
}

/*
 * The rows of a computer's page, as the desktop's sidebar has them: each
 * starts with its icon, and the names of a project's worktrees line up with
 * the project's.
 */

const PAD = 16
const ICON = 18
const GAP = 10
/** Where a row's name starts. */
const NAME_X = PAD + ICON + GAP

/** How many sessions the second line of a place's row shows, before the number of the others. */
const SHOWN_SESSIONS = 6

function usePressedStyle(twoLines: boolean, paddingLeft = PAD) {
  const colors = useColors()
  return ({ pressed }: { pressed: boolean }) => [
    styles.listRow,
    twoLines ? styles.twoLines : styles.oneLine,
    { paddingLeft },
    pressed && { backgroundColor: colors.accent },
  ]
}

/** The room of a row's icon, beside its first line. */
function IconRoom({ children }: { children: ReactNode }) {
  return <View style={styles.iconRoom}>{children}</View>
}

/** The branch after a place's name, lighter, with its icon. */
export function Branch({ branch }: { branch: string }) {
  const colors = useColors()
  if (branch === '') return null
  return (
    <View style={styles.branch}>
      <Icon name="git-branch" size={12} color={colors.muted} />
      <Text numberOfLines={1} style={[styles.branchText, { color: colors.muted }]}>
        {branch}
      </Text>
    </View>
  )
}

function MissingBadge() {
  const t = useMessages()
  const colors = useColors()
  return (
    <View style={[styles.badge, { borderColor: colors.border }]}>
      <Text style={[styles.badgeText, { color: colors.muted }]}>{t.projects.missing}</Text>
    </View>
  )
}

export function NewChatRow({ onPress }: { onPress(): void }) {
  const t = useMessages()
  const colors = useColors()
  const style = usePressedStyle(false)
  return (
    <Pressable onPress={onPress} style={style}>
      <IconRoom>
        <Icon name="pencil-sparkles" size={ICON} color={colors.foreground} />
      </IconRoom>
      <Text style={[styles.listName, { color: colors.foreground }]}>{t.sidebar.newChat}</Text>
    </Pressable>
  )
}

export function GroupLabel({ children }: { children: string }) {
  const colors = useColors()
  return <Text style={[styles.label, { color: colors.muted }]}>{children}</Text>
}

/** A session that waits on the user: its agent, name and light, and under them where it runs. */
export function NeedsYouRow({
  view,
  session,
  onPress,
}: {
  view: ComputerView
  session: SessionView
  onPress(): void
}) {
  const t = useMessages()
  const colors = useColors()
  const style = usePressedStyle(true)
  return (
    <Pressable onPress={onPress} style={style}>
      <IconRoom>
        <AgentIcon toolId={session.info.toolId} />
      </IconRoom>
      <View style={styles.listText}>
        <Text numberOfLines={1} style={[styles.listName, { color: colors.foreground }]}>
          {nameOf(view, session)}
        </Text>
        <Text numberOfLines={1} style={[styles.sub, styles.where, { color: colors.muted }]}>
          {whereOf(view, session, t)}
        </Text>
      </View>
      <View style={styles.lightRoom}>
        <StateLight state={stateOf(view, session)} />
      </View>
    </Pressable>
  )
}

/**
 * The second line of a place's row: with several sessions open there, each
 * one's agent and light, the first few of them, then how many more there
 * are; otherwise the agent and name of the one open, or else of the one
 * opened last. Nothing without sessions.
 */
function PlaceLine({ view, place }: { view: ComputerView; place: Place }) {
  const colors = useColors()
  const open = openSessionsIn(view, place)
  if (open.length > 1) {
    return (
      <View style={styles.chips}>
        {open.slice(0, SHOWN_SESSIONS).map((session) => (
          <View key={session.info.id} style={styles.chip}>
            <AgentIcon toolId={session.info.toolId} size={14} />
            <StateLight state={stateOf(view, session)} />
          </View>
        ))}
        {open.length > SHOWN_SESSIONS && (
          <Text style={[styles.sub, { color: colors.muted }]}>+{open.length - SHOWN_SESSIONS}</Text>
        )}
      </View>
    )
  }
  const only = open[0]
  const closed = only === undefined ? closedSessionsIn(view, place)[0] : undefined
  const lead =
    only !== undefined
      ? { toolId: only.info.toolId, name: nameOf(view, only) }
      : closed && { toolId: closed.toolId, name: sessionName(closed) }
  if (lead === undefined) return null
  return (
    <View style={styles.lead}>
      <AgentIcon toolId={lead.toolId} size={14} />
      <Text
        numberOfLines={1}
        style={[styles.sub, styles.shrink, styles.soft, { color: colors.foreground }]}
      >
        {lead.name}
      </Text>
    </View>
  )
}

/**
 * Where sessions run: a project's own folder, whose row is the project's,
 * with its folder icon, or one of its worktrees, whose name lines up with
 * the project's. After the name, its branch; under it, its sessions (see
 * `PlaceLine`); at its end, the light of those open.
 */
export function PlaceRow({
  view,
  place,
  onPress,
}: {
  view: ComputerView
  place: Place
  onPress(): void
}) {
  const colors = useColors()
  const open = openSessionsIn(view, place)
  const twoLines = open.length > 0 || closedSessionsIn(view, place).length > 0
  const summary = sessionsSummary(open.map((session) => stateOf(view, session)))
  const own = place.path === null
  const style = usePressedStyle(twoLines, own ? PAD : NAME_X)
  return (
    <Pressable onPress={onPress} style={style}>
      {own && (
        <IconRoom>
          <Icon name="folder" size={ICON} color={colors.foreground} />
        </IconRoom>
      )}
      <View style={styles.listText}>
        <View style={styles.firstLine}>
          <Text
            numberOfLines={1}
            style={[styles.listName, styles.shrink, { color: colors.foreground }]}
          >
            {place.name}
          </Text>
          <Branch branch={place.branch} />
          {place.missing && <MissingBadge />}
        </View>
        {twoLines && <PlaceLine view={view} place={place} />}
      </View>
      {summary !== null && (
        <View style={styles.lightRoom}>
          <StateLight state={summary.state} />
        </View>
      )}
    </Pressable>
  )
}

/** A chat: its agent, name and light, while it runs. */
export function ChatRow({ row, onPress }: { row: ListRow; onPress(): void }) {
  const colors = useColors()
  const style = usePressedStyle(false)
  return (
    <Pressable onPress={onPress} style={style}>
      <IconRoom>
        <AgentIcon toolId={row.toolId} />
      </IconRoom>
      <Text numberOfLines={1} style={[styles.listName, styles.fill, { color: colors.foreground }]}>
        {row.name}
      </Text>
      {row.state !== null && <StateLight state={row.state} />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingLeft: 16,
    paddingRight: 16,
  },
  text: { flex: 1, minWidth: 0, paddingVertical: 10 },
  name: { fontSize: 15 },
  detail: { fontSize: 13, marginTop: 2 },
  listRow: { flexDirection: 'row', gap: GAP, paddingRight: PAD },
  oneLine: { minHeight: 48, alignItems: 'center' },
  twoLines: { alignItems: 'flex-start', paddingVertical: 9 },
  iconRoom: { width: ICON, height: 20, alignItems: 'center', justifyContent: 'center' },
  listText: { flex: 1, minWidth: 0 },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  firstLine: { flexDirection: 'row', alignItems: 'center', minWidth: 0, height: 20 },
  listName: { fontSize: 15, lineHeight: 20 },
  sub: { fontSize: 13, lineHeight: 18 },
  where: { marginTop: 2 },
  branch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 6,
    flexShrink: 100,
    minWidth: 0,
  },
  branchText: { fontSize: 13, flexShrink: 1 },
  badge: {
    marginLeft: 6,
    paddingHorizontal: 5,
    height: 18,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  badgeText: { fontSize: 11, fontWeight: '500' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 18, marginTop: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  lead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 18,
    marginTop: 4,
    minWidth: 0,
  },
  soft: { opacity: 0.7 },
  lightRoom: { height: 20, justifyContent: 'center' },
  label: {
    fontSize: 13,
    fontWeight: '500',
    paddingHorizontal: PAD,
    paddingTop: 14,
    paddingBottom: 4,
  },
})

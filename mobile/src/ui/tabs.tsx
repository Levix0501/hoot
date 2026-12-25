import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { SessionState } from '../../../src/renderer/lib/session-state'
import type { ToolId } from '../../../src/shared/tools'
import { nameOf, placeOf, type Place } from '../state/selectors'
import { useHoot } from '../state/store'
import { AgentIcon } from './agent-icon'
import { Branch } from './rows'
import { StateLight } from './state-light'
import { useColors } from './theme'

/** A place's name and branch, as the title of the page of its sessions. */
function PlaceTitle({ place }: { place: Place }) {
  const colors = useColors()
  return (
    <View style={styles.title}>
      <Text numberOfLines={1} style={[styles.titleText, { color: colors.foreground }]}>
        {place.name}
      </Text>
      <Branch branch={place.branch} />
    </View>
  )
}

/**
 * The title of a session's page: the name and branch of the place it runs
 * in, whose tabs the page shows, or its own name while the computer does not
 * list its project.
 */
export function SessionTitle({ computer, session }: { computer: string; session: string }) {
  const colors = useColors()
  const view = useHoot((state) => state.views[computer])
  const shown = view?.sessions[session]
  if (view === undefined || shown === undefined) return null
  const place = placeOf(view, shown)
  if (place !== undefined) return <PlaceTitle place={place} />
  return (
    <Text numberOfLines={1} style={[styles.title, styles.titleText, { color: colors.foreground }]}>
      {nameOf(view, shown)}
    </Text>
  )
}

/**
 * The tab of one of a place's sessions, over its terminal: its agent, name
 * and light; grey while it is closed.
 */
export function SessionTab({
  toolId,
  name,
  state,
  active,
  onPress,
}: {
  toolId: ToolId
  name: string
  /** Its light; `null` while it is closed. */
  state: SessionState | null
  active: boolean
  onPress(): void
}) {
  const colors = useColors()
  const closed = state === null
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.sessionTab,
        (active || pressed) && { backgroundColor: colors.accent },
      ]}
    >
      <AgentIcon toolId={toolId} size={14} dim={closed} />
      <Text
        numberOfLines={1}
        style={[
          styles.sessionTabText,
          { color: closed ? colors.faint : active ? colors.foreground : colors.muted },
        ]}
      >
        {name}
      </Text>
      {state !== null && <StateLight state={state} />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  title: { flexDirection: 'row', alignItems: 'center', maxWidth: 260 },
  titleText: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  sessionTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    maxWidth: 220,
  },
  sessionTabText: { fontSize: 13, flexShrink: 1 },
})

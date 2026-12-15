import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { SessionState } from '../../../src/renderer/lib/session-state'
import { Icon, type IconName } from './icon'
import { StateLight } from './state-light'
import { useColors } from './theme'

/** A row of a list: a name, indented by its level, and at its end, its light, if any. */
export function Row({
  name,
  level = 0,
  state = null,
  icon,
  detail,
  onPress,
  onLongPress,
  trailing,
}: {
  name: string
  level?: number
  state?: SessionState | null
  icon?: IconName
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
      style={({ pressed }) => [
        styles.row,
        { paddingLeft: 16 + level * 16 },
        pressed && { backgroundColor: colors.accent },
      ]}
    >
      {icon && <Icon name={icon} size={16} color={colors.muted} />}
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

/** The title of a group of rows, with its action at its end. */
export function GroupTitle({
  title,
  level = 0,
  icon,
  muted = false,
  action,
  onAction,
}: {
  title: string
  level?: number
  icon?: IconName
  muted?: boolean
  action?: IconName
  onAction?: () => void
}) {
  const colors = useColors()
  return (
    <View style={[styles.title, { paddingLeft: 16 + level * 16 }]}>
      {icon && <Icon name={icon} size={14} color={colors.muted} />}
      <Text
        numberOfLines={1}
        style={[
          level === 0 ? styles.titleText : styles.subtitleText,
          { color: muted || level > 0 ? colors.muted : colors.foreground },
        ]}
      >
        {title}
      </Text>
      {action && onAction && (
        <Pressable hitSlop={10} onPress={onAction} style={styles.action}>
          <Icon name={action} size={18} color={colors.muted} />
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingRight: 16,
  },
  text: { flex: 1, minWidth: 0, paddingVertical: 10 },
  name: { fontSize: 15 },
  detail: { fontSize: 13, marginTop: 2 },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingRight: 16,
    marginTop: 8,
  },
  titleText: { flex: 1, fontSize: 13, fontWeight: '600' },
  subtitleText: { flex: 1, fontSize: 13 },
  action: { padding: 4 },
})

import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Icon, type IconName } from '../ui/icon'
import { useColors } from '../ui/theme'
import type { TerminalKey } from './messages'

/**
 * How far the keyboard reaches into a view, while it is up: the view keeps
 * its place and takes that much padding at its bottom. With the system's
 * edge-to-edge windows, Android no longer makes room for the keyboard
 * either, so both systems are measured the same way.
 */
export function useKeyboardInset(): [
  ref: (view: ComponentRef<typeof View> | null) => void,
  inset: number,
] {
  const view = useRef<ComponentRef<typeof View>>(null)
  const ref = useCallback((node: ComponentRef<typeof View> | null) => {
    view.current = node
  }, [])
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) => {
      const top = event.endCoordinates.screenY
      view.current?.measureInWindow((_x, y, _width, height) => {
        if (ios) {
          LayoutAnimation.configureNext({
            duration: event.duration,
            update: { type: LayoutAnimation.Types.keyboard },
          })
        }
        setInset(Math.max(0, y + height - top))
      })
    })
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (event) => {
      if (ios) {
        LayoutAnimation.configureNext({
          duration: event.duration,
          update: { type: LayoutAnimation.Types.keyboard },
        })
      }
      setInset(0)
    })
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])
  return [ref, inset]
}

const KEYS: { key: TerminalKey; label?: string; icon?: IconName }[] = [
  { key: 'escape', label: 'esc' },
  { key: 'tab', label: 'tab' },
  { key: 'backtab', label: '⇧tab' },
  { key: 'up', icon: 'arrow-up' },
  { key: 'down', icon: 'arrow-down' },
  { key: 'left', icon: 'arrow-left' },
  { key: 'right', icon: 'arrow-right' },
  { key: 'interrupt', label: '^C' },
]

/**
 * The keys a phone's keyboard lacks, which terminal programs take, and at
 * the row's end the key that brings the system keyboard up for the
 * terminal, or takes it down.
 */
export function KeyRow({
  keyboardUp,
  onKey,
  onKeyboard,
}: {
  keyboardUp: boolean
  onKey(key: TerminalKey): void
  onKeyboard(): void
}) {
  const colors = useColors()
  const keyStyle = ({ pressed }: { pressed: boolean }) => [
    styles.key,
    { backgroundColor: pressed ? colors.border : colors.field },
  ]
  return (
    <View style={styles.row}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        style={styles.scroll}
        contentContainerStyle={styles.keys}
      >
        {KEYS.map(({ key, label, icon }) => (
          <Pressable key={key} onPress={() => onKey(key)} style={keyStyle}>
            {icon ? (
              <Icon name={icon} size={16} color={colors.foreground} />
            ) : (
              <Text style={[styles.keyText, { color: colors.foreground }]}>{label}</Text>
            )}
          </Pressable>
        ))}
      </ScrollView>
      <Pressable onPress={onKeyboard} style={keyStyle}>
        <Icon name={keyboardUp ? 'keyboard-off' : 'keyboard'} size={18} color={colors.foreground} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 12, paddingVertical: 6 },
  scroll: { flex: 1 },
  keys: { gap: 6, paddingHorizontal: 12 },
  key: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 13, fontWeight: '500' },
})

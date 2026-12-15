import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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

/** The keys a phone's keyboard lacks, which terminal programs take. */
export function KeyRow({ onKey }: { onKey(key: TerminalKey): void }) {
  const colors = useColors()
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      contentContainerStyle={styles.keys}
    >
      {KEYS.map(({ key, label, icon }) => (
        <Pressable
          key={key}
          onPress={() => onKey(key)}
          style={({ pressed }) => [
            styles.key,
            { backgroundColor: pressed ? colors.border : colors.field },
          ]}
        >
          {icon ? (
            <Icon name={icon} size={16} color={colors.foreground} />
          ) : (
            <Text style={[styles.keyText, { color: colors.foreground }]}>{label}</Text>
          )}
        </Pressable>
      ))}
    </ScrollView>
  )
}

/**
 * Where the user writes what goes to the session: the system's keyboard,
 * with its suggestions and input methods, writes here rather than into the
 * terminal. Sending pastes the text, as the terminal pastes, then presses
 * Return; with nothing written, it only presses Return.
 */
export function Composer({ onSend }: { onSend(text: string): void }) {
  const colors = useColors()
  const [text, setText] = useState('')
  const send = () => {
    onSend(text)
    setText('')
  }
  return (
    <View style={styles.composer}>
      <TextInput
        style={[styles.field, { backgroundColor: colors.field, color: colors.foreground }]}
        value={text}
        onChangeText={setText}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        textAlignVertical="center"
      />
      <Pressable
        hitSlop={6}
        onPress={send}
        style={({ pressed }) => [
          styles.send,
          { backgroundColor: colors.foreground, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        <Icon
          name={text === '' ? 'corner-down-left' : 'arrow-up'}
          size={18}
          color={colors.background}
        />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  keys: { gap: 6, paddingHorizontal: 12, paddingVertical: 6 },
  key: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 13, fontWeight: '500' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 2,
    paddingBottom: 8,
  },
  field: {
    flex: 1,
    minHeight: 38,
    maxHeight: 120,
    borderRadius: 19,
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'ios' ? 10 : 6,
    paddingBottom: Platform.OS === 'ios' ? 10 : 6,
    fontSize: 16,
  },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
})

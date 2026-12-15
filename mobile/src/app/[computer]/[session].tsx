import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { describeExit, isNormalExit } from '../../../../src/shared/session'
import { startingSize } from '../../state/actions'
import { clientOf } from '../../state/hoot'
import { nameOf } from '../../state/selectors'
import { useHoot } from '../../state/store'
import { Composer, KeyRow, useKeyboardInset } from '../../terminal/controls'
import { TerminalView, type TerminalControls } from '../../terminal/terminal-view'
import { LINK_TEXT } from '../../ui/texts'
import { useColors } from '../../ui/theme'

/**
 * A session's terminal, with what a phone's keyboard lacks below it: keys
 * terminal programs take, and a field the system's keyboard writes in.
 */
export default function Session() {
  const params = useLocalSearchParams<{ computer: string; session: string }>()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [keyboardRef, keyboardInset] = useKeyboardInset()
  const terminal = useRef<TerminalControls>(null)
  /** Set while the session is resumed: it goes, for the one that continues it. */
  const resuming = useRef(false)
  const view = useHoot((state) => state.views[params.computer])
  const session = view?.sessions[params.session]
  const gone = view === undefined || (view.listed && session === undefined)

  // Closed, here or on the computer: its page goes too.
  useEffect(() => {
    if (gone && !resuming.current && router.canGoBack()) router.back()
  }, [gone])

  if (view === undefined || session === undefined) return <Stack.Screen options={{ title: '' }} />
  const { info } = session
  const connected = view.link === 'connected'
  const ended = info.status === 'exited' && info.exit !== null
  const chat = view.chats.find((candidate) => candidate.id === info.chatId)
  const saved = view.savedSessions.find((candidate) => candidate.id === info.savedSessionId)
  // As on the desktop: a chat's or saved session's agent that ended any other way than normally can be resumed.
  const resumable = (chat ?? saved) !== undefined && info.exit !== null && !isNormalExit(info.exit)

  const close = () => void clientOf(params.computer)?.closeSession(info.id)

  const resume = async () => {
    const client = clientOf(params.computer)
    if (client === undefined || resuming.current) return
    resuming.current = true
    const result = chat
      ? await client.openChat(chat.id, startingSize())
      : await client.openSaved(saved?.id ?? '', startingSize())
    resuming.current = false
    if (result.ok) {
      router.replace({
        pathname: '/[computer]/[session]',
        params: { computer: params.computer, session: result.sessionId },
      })
      return
    }
    Alert.alert('Could not open the session.', result.message)
    // It was closed to start the one that continues it.
    if (useHoot.getState().views[params.computer]?.sessions[info.id] === undefined) router.back()
  }

  const send = (text: string) => {
    if (text !== '') terminal.current?.paste(text)
    terminal.current?.key('enter')
  }

  return (
    <>
      <Stack.Screen options={{ title: nameOf(view, session) }} />
      <View
        ref={keyboardRef}
        style={[
          styles.screen,
          { paddingBottom: keyboardInset > 0 ? keyboardInset : insets.bottom },
        ]}
      >
        <View style={styles.terminal}>
          <TerminalView
            ref={terminal}
            computerId={params.computer}
            sessionId={info.id}
            scheme={colors.scheme}
            background={colors.background}
            windowsPty={view.windowsPty}
            keyboardUp={keyboardInset > 0}
          />
          {view.link !== 'connected' && (
            <View pointerEvents="none" style={styles.overlay}>
              <View
                style={[styles.pill, { backgroundColor: colors.field, borderColor: colors.border }]}
              >
                <Text style={[styles.pillText, { color: colors.muted }]}>
                  {LINK_TEXT[view.link]}
                </Text>
              </View>
            </View>
          )}
        </View>
        {ended ? (
          <View style={[styles.ended, { borderTopColor: colors.border }]}>
            <Text
              style={[
                styles.endedText,
                { color: info.exit?.abnormal ? colors.destructive : colors.muted },
              ]}
            >
              {info.exit && describeExit(info.exit)}
            </Text>
            {connected && (
              <Pressable
                onPress={resumable ? () => void resume() : close}
                style={({ pressed }) => [
                  styles.endedButton,
                  {
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.accent : 'transparent',
                  },
                ]}
              >
                <Text style={[styles.endedButtonText, { color: colors.foreground }]}>
                  {resumable ? 'Resume' : 'Close'}
                </Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={!connected && styles.disabled} pointerEvents={connected ? 'auto' : 'none'}>
            <KeyRow onKey={(key) => terminal.current?.key(key)} />
            <Composer onSend={send} />
          </View>
        )}
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  terminal: { flex: 1 },
  overlay: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center' },
  pill: {
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  pillText: { fontSize: 13 },
  ended: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  endedText: { flex: 1, fontSize: 14 },
  endedButton: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  endedButtonText: { fontSize: 14, fontWeight: '500' },
  disabled: { opacity: 0.4 },
})

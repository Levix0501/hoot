import { useLocalSearchParams, useNavigation } from 'expo-router'
import { useEffect, useRef, type ComponentRef } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { describeExit, isNormalExit, sessionName } from '../../../../src/shared/session'
import { newSessionSheet, startingSize, useNextTab } from '../../state/actions'
import { clientOf } from '../../state/hoot'
import {
  closedSessionsIn,
  nameOf,
  openSessionsIn,
  placeOf,
  stateOf,
  type Place,
} from '../../state/selectors'
import { useHoot, type ComputerView } from '../../state/store'
import { KeyRow, useKeyboardInset } from '../../terminal/controls'
import { TerminalView, type TerminalControls } from '../../terminal/terminal-view'
import { Icon } from '../../ui/icon'
import { useMessages } from '../../ui/messages'
import { SessionTab } from '../../ui/tabs'
import { linkText } from '../../ui/texts'
import { useColors } from '../../ui/theme'

interface Span {
  x: number
  width: number
}

/** Scrolls a row of tabs only as far as it takes to show one of them whole. */
function reveal(
  scroll: ComponentRef<typeof ScrollView> | null,
  tab: Span | undefined,
  seen: Span,
): void {
  if (tab === undefined || seen.width === 0) return
  if (tab.x < seen.x + 8) scroll?.scrollTo({ x: Math.max(0, tab.x - 8) })
  else if (tab.x + tab.width > seen.x + seen.width - 8) {
    scroll?.scrollTo({ x: tab.x + tab.width - seen.width + 8 })
  }
}

/**
 * The tabs of a place's sessions, as the desktop has them over its
 * terminals: those open, in the order they started; a `+` that starts one;
 * then those closed, grey, the one opened last first, each of which opens
 * again with a tap.
 */
function SessionTabs({
  computerId,
  view,
  place,
  current,
  show,
}: {
  computerId: string
  view: ComputerView
  place: Place
  current: string
  show(sessionId: string): void
}) {
  const t = useMessages()
  const colors = useColors()
  const open = openSessionsIn(view, place)
  const closed = closedSessionsIn(view, place)
  const connected = view.link === 'connected'
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const tabs = useRef(new Map<string, Span>())
  /** The part of the row in view. */
  const seen = useRef<Span>({ x: 0, width: 0 })
  const revealCurrent = () => reveal(scroll.current, tabs.current.get(current), seen.current)

  // The tab of the session shown comes into view.
  useEffect(
    () => reveal(scroll.current, tabs.current.get(current), seen.current),
    [current, scroll, tabs, seen],
  )

  const reopen = async (savedId: string) => {
    const client = clientOf(computerId)
    if (client === undefined || !connected) return
    const result = await client.openSaved(savedId, startingSize())
    if (result.ok) show(result.sessionId)
    else Alert.alert(t.sessions.couldNotOpen, result.message)
  }

  return (
    <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.tabsContent}
        scrollEventThrottle={16}
        onScroll={(event) => {
          seen.current.x = event.nativeEvent.contentOffset.x
        }}
        onLayout={(event) => {
          seen.current.width = event.nativeEvent.layout.width
          revealCurrent()
        }}
      >
        {open.map((session) => (
          <View
            key={session.info.id}
            onLayout={(event) => {
              tabs.current.set(session.info.id, event.nativeEvent.layout)
              if (session.info.id === current) revealCurrent()
            }}
          >
            <SessionTab
              toolId={session.info.toolId}
              name={nameOf(view, session)}
              state={stateOf(view, session)}
              active={session.info.id === current}
              onPress={() => show(session.info.id)}
            />
          </View>
        ))}
        {connected && !place.missing && (
          <Pressable
            hitSlop={6}
            onPress={() => newSessionSheet(computerId, place.root, place.path, true)}
            style={styles.plus}
          >
            <Icon name="plus" size={16} color={colors.muted} />
          </Pressable>
        )}
        {closed.map((saved) => (
          <SessionTab
            key={saved.id}
            toolId={saved.toolId}
            name={sessionName(saved)}
            state={null}
            active={false}
            onPress={() => void reopen(saved.id)}
          />
        ))}
      </ScrollView>
    </View>
  )
}

/**
 * A session's terminal, with what a phone's keyboard lacks below it: keys
 * terminal programs take. A session in a project's folder shows over it the
 * tabs of the folder's sessions, whose name and branch the header shows.
 */
export default function Session() {
  const t = useMessages()
  const { computer: computerId, session: sessionId } = useLocalSearchParams<{
    computer: string
    session: string
  }>()
  // The page's own, as it may be under a sheet.
  const navigation = useNavigation<{
    setParams(params: { session: string }): void
    canGoBack(): boolean
    goBack(): void
  }>()
  /** Shows another session on the page, in place of the one it shows. */
  const show = (id: string) => navigation.setParams({ session: id })
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [keyboardRef, keyboardInset] = useKeyboardInset()
  const terminal = useRef<TerminalControls>(null)
  /** Set while the session is resumed: it goes, for the one that continues it. */
  const resuming = useRef(false)
  const view = useHoot((state) => state.views[computerId])
  const session = view?.sessions[sessionId]
  const gone = view === undefined || (view.listed && session === undefined)
  const place = view && session && placeOf(view, session)
  const nextTab = useNextTab((state) => state.sessionId)
  /** The open sessions of its place as they were last, in the order of their tabs. */
  const siblings = useRef<string[]>([])
  const ended = session?.info.status === 'exited' && session.info.exit !== null

  // An ended session takes no typing, and the keyboard's key goes with its
  // row: so does the keyboard.
  useEffect(() => {
    if (ended) terminal.current?.blur()
  }, [ended, terminal])

  // Kept once the session went, for the page to show one of them.
  useEffect(() => {
    if (view !== undefined && place !== undefined) {
      siblings.current = openSessionsIn(view, place).map((sibling) => sibling.info.id)
    }
  })

  // Closed, here or on the computer: the page shows the session of the tab
  // beside it, the one after it first, or goes.
  useEffect(() => {
    if (!gone || resuming.current) return
    const ids = siblings.current
    const index = ids.indexOf(sessionId)
    const next = index === -1 ? undefined : (ids[index + 1] ?? ids[index - 1])
    const sessions = useHoot.getState().views[computerId]?.sessions
    if (next !== undefined && sessions?.[next] !== undefined)
      navigation.setParams({ session: next })
    else if (navigation.canGoBack()) navigation.goBack()
  }, [gone, computerId, sessionId, navigation])

  // A session started from the tabs' `+`.
  useEffect(() => {
    if (nextTab === null) return
    useNextTab.setState({ sessionId: null })
    navigation.setParams({ session: nextTab })
  }, [nextTab, navigation])

  if (view === undefined || session === undefined) return null
  const { info } = session
  const connected = view.link === 'connected'
  const chat = view.chats.find((candidate) => candidate.id === info.chatId)
  const saved = view.savedSessions.find((candidate) => candidate.id === info.savedSessionId)
  // As on the desktop: a chat's or saved session's agent that ended any other way than normally can be resumed.
  const resumable = (chat ?? saved) !== undefined && info.exit !== null && !isNormalExit(info.exit)
  const keyboardUp = keyboardInset > 0

  const close = () => void clientOf(computerId)?.closeSession(info.id)

  const resume = async () => {
    const client = clientOf(computerId)
    if (client === undefined || resuming.current) return
    resuming.current = true
    const result = chat
      ? await client.openChat(chat.id, startingSize())
      : await client.openSaved(saved?.id ?? '', startingSize())
    resuming.current = false
    if (result.ok) {
      show(result.sessionId)
      return
    }
    Alert.alert(t.sessions.couldNotOpen, result.message)
    // It was closed to start the one that continues it.
    if (useHoot.getState().views[computerId]?.sessions[info.id] === undefined) navigation.goBack()
  }

  return (
    <View
      ref={keyboardRef}
      style={[styles.screen, { paddingBottom: keyboardUp ? keyboardInset : insets.bottom }]}
    >
      {place && (
        <SessionTabs
          computerId={computerId}
          view={view}
          place={place}
          current={info.id}
          show={show}
        />
      )}
      <View style={styles.terminal}>
        <TerminalView
          ref={terminal}
          computerId={computerId}
          sessionId={info.id}
          scheme={colors.scheme}
          background={colors.background}
          windowsPty={view.windowsPty}
          keyboardUp={keyboardUp}
        />
        {view.link !== 'connected' && (
          <View pointerEvents="none" style={styles.overlay}>
            <View
              style={[styles.pill, { backgroundColor: colors.field, borderColor: colors.border }]}
            >
              <Text style={[styles.pillText, { color: colors.muted }]}>
                {linkText(view.link, t)}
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
                {resumable ? t.sessions.resume : t.common.close}
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={!connected && styles.disabled} pointerEvents={connected ? 'auto' : 'none'}>
          <KeyRow
            keyboardUp={keyboardUp}
            onKey={(key) => terminal.current?.key(key)}
            onKeyboard={() => (keyboardUp ? terminal.current?.blur() : terminal.current?.focus())}
          />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: { borderBottomWidth: StyleSheet.hairlineWidth },
  tabsContent: { alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 44 },
  plus: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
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

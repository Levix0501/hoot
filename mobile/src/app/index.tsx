import { router, Stack } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { WorkItem } from '../../../src/renderer/store/work-items'
import { messages } from '../../../src/shared/i18n/messages'
import { formatAddress } from '../../../src/shared/remote'
import { clientOf, reconnect } from '../state/hoot'
import { useHoot, type PairedComputer } from '../state/store'
import { removeFromQueue } from '../state/task-actions'
import { useTaskSections } from '../state/tasks'
import { choose } from '../ui/choose'
import { addComputer, HomeTitle, NewIssueButton, ProjectsButton } from '../ui/header-buttons'
import { useMessages } from '../ui/messages'
import { ComposerLauncher, TaskList } from '../ui/tasks'
import { linkText } from '../ui/texts'
import { useColors } from '../ui/theme'

/** Over the tasks while the computer is not connected: why, and for one that forgot the phone, Pair. */
function LinkBanner({ computer }: { computer: PairedComputer }) {
  const t = useMessages()
  const colors = useColors()
  const link = useHoot((state) => state.views[computer.id]?.link ?? 'connecting')
  if (link === 'connected') return null
  // Paired anew, at the first address it has.
  const repair = () =>
    router.push({
      pathname: '/pair',
      params: { address: formatAddress({ host: computer.hosts[0]!, port: computer.port }) },
    })
  return (
    <View style={[styles.banner, { backgroundColor: colors.accent }]}>
      <Text style={[styles.bannerText, { color: colors.muted }]}>{linkText(link, t)}</Text>
      {link === 'unpaired' && (
        <Pressable hitSlop={8} onPress={repair}>
          <Text style={[styles.bannerAction, { color: colors.foreground }]}>
            {t.computers.pair}
          </Text>
        </Pressable>
      )}
    </View>
  )
}

/**
 * The header over a computer's tasks: its name, which switches computers,
 * its projects and chats, and an issue written by hand. Without a
 * computer, it has no buttons, as an empty one would still show its
 * background on iOS.
 */
const tasksHeader = {
  headerTitle: () => <HomeTitle />,
  headerLeft: () => <ProjectsButton />,
  headerRight: () => <NewIssueButton />,
}
const emptyHeader = {
  title: 'Hoot',
  headerTitle: undefined,
  headerLeft: undefined,
  headerRight: undefined,
}

/** A long press on a queued task offers to take it out of the queue. */
function queuedMenu(computerId: string, item: WorkItem): void {
  choose(
    [messages().tasks.removeFromQueue],
    () => void removeFromQueue(computerId, item.issue.id),
    { title: item.issue.title, destructive: 0 },
  )
}

/**
 * The tasks of the computer shown, by whose move it is: those that need the
 * user, those whose agents work, the queue, and the latest done; at the
 * foot, the box that tells the agent writing issues what needs doing.
 */
function Tasks({ computer }: { computer: PairedComputer }) {
  const insets = useSafeAreaInsets()
  const sections = useTaskSections(computer.id)
  const sending = useHoot((state) => state.views[computer.id]?.sending ?? [])
  const [refreshing, setRefreshing] = useState(false)
  const id = computer.id

  const refresh = () => {
    setRefreshing(true)
    reconnect(id)
    clientOf(id)?.focused()
    setTimeout(() => setRefreshing(false), 600)
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={tasksHeader} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <LinkBanner computer={computer} />
        {sections !== null && (
          <TaskList
            computerId={id}
            sections={sections}
            sending={sending}
            onLongPressQueued={(item) => queuedMenu(id, item)}
          />
        )}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + 6 }]}>
        <ComposerLauncher
          onPress={() => router.push({ pathname: '/[computer]/writer', params: { computer: id } })}
        />
      </View>
    </View>
  )
}

/** The phone's home: the tasks of the computer chosen last, or, before it paired with any, Add Computer. */
export default function Home() {
  const t = useMessages()
  const colors = useColors()
  const loaded = useHoot((state) => state.loaded)
  const computer = useHoot((state) => state.computers[0])
  if (computer !== undefined) return <Tasks computer={computer} />
  if (!loaded) return <Stack.Screen options={emptyHeader} />
  return (
    <View style={styles.empty}>
      <Stack.Screen options={emptyHeader} />
      <Pressable
        onPress={addComputer}
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: colors.foreground, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        <Text style={[styles.primaryText, { color: colors.background }]}>
          {t.computers.addComputerButton}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingTop: 6, paddingBottom: 20 },
  foot: { paddingTop: 8 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 8,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 10,
  },
  bannerText: { fontSize: 14 },
  bannerAction: { fontSize: 14, fontWeight: '600' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  primary: { paddingHorizontal: 20, height: 44, borderRadius: 10, justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '600' },
})

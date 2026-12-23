import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { sessionsSummary } from '../../../../src/renderer/lib/session-state'
import { formatAddress } from '../../../../src/shared/remote'
import { newSessionSheet, openPlace, openRow, showSession } from '../../state/actions'
import { clientOf, reconnect } from '../../state/hoot'
import { chatRows, needingYou, projectPlaces, stateOf } from '../../state/selectors'
import { useHoot } from '../../state/store'
import { useMessages } from '../../ui/messages'
import { ChatRow, GroupLabel, NeedsYouRow, NewChatRow, PlaceRow } from '../../ui/rows'
import { ListTabs, type ListTab } from '../../ui/tabs'
import { linkText } from '../../ui/texts'
import { useColors } from '../../ui/theme'

/**
 * A computer, as the desktop's sidebar shows it: New chat; Needs you, while
 * sessions wait on the user; then Projects | Chats, with a row for each
 * folder sessions run in, a project's own and its worktrees, or for each
 * chat.
 */
export default function Computer() {
  const t = useMessages()
  const { computer: id } = useLocalSearchParams<{ computer: string }>()
  const colors = useColors()
  const view = useHoot((state) => state.views[id])
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<ListTab>('projects')

  if (view === undefined) return <Stack.Screen options={{ title: '' }} />
  const connected = view.link === 'connected'
  // Unknown until the computer lists them.
  const hasAgents = view.agents === null || view.agents.length > 0
  const needing = needingYou(view)
  const sessions = Object.values(view.sessions)
  const lightOf = (chats: boolean) =>
    sessionsSummary(
      sessions
        .filter((session) => (session.info.chatId !== null) === chats)
        .map((session) => stateOf(view, session)),
    )?.state ?? null

  // Paired anew, at the first address it has.
  const repair = () => {
    const computer = useHoot.getState().computers.find((candidate) => candidate.id === id)
    router.push({
      pathname: '/pair',
      params: computer
        ? { address: formatAddress({ host: computer.hosts[0]!, port: computer.port }) }
        : {},
    })
  }

  const refresh = () => {
    setRefreshing(true)
    reconnect(id)
    clientOf(id)?.focused()
    setTimeout(() => setRefreshing(false), 600)
  }

  return (
    <>
      <Stack.Screen options={{ title: view.name }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        // The tabs stay at the top while their rows scroll.
        stickyHeaderIndices={[1]}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <View>
          {view.link !== 'connected' && (
            <View style={[styles.banner, { backgroundColor: colors.accent }]}>
              <Text style={[styles.bannerText, { color: colors.muted }]}>
                {linkText(view.link, t)}
              </Text>
              {view.link === 'unpaired' && (
                <Pressable hitSlop={8} onPress={repair}>
                  <Text style={[styles.bannerAction, { color: colors.foreground }]}>
                    {t.computers.pair}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {connected && hasAgents && <NewChatRow onPress={() => newSessionSheet(id, null, null)} />}
          {needing.length > 0 && <GroupLabel>{t.phone.needsYou}</GroupLabel>}
          {needing.map((session) => (
            <NeedsYouRow
              key={session.info.id}
              view={view}
              session={session}
              onPress={() => showSession(id, session.info.id)}
            />
          ))}
        </View>
        <ListTabs
          tab={tab}
          lights={{ projects: lightOf(false), chats: lightOf(true) }}
          onChange={setTab}
        />
        <View>
          {tab === 'projects'
            ? projectPlaces(view).flatMap(({ places }) =>
                places.map((place) => (
                  <PlaceRow
                    key={place.key}
                    view={view}
                    place={place}
                    onPress={() => void openPlace(id, place)}
                  />
                )),
              )
            : chatRows(view).map((row) => (
                <ChatRow key={row.key} row={row} onPress={() => void openRow(id, row.target)} />
              ))}
        </View>
      </ScrollView>
    </>
  )
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 10,
  },
  bannerText: { fontSize: 14 },
  bannerAction: { fontSize: 14, fontWeight: '600' },
})

import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { formatAddress } from '../../../../src/shared/remote'
import { openPlace, showSession } from '../../state/actions'
import { clientOf, reconnect } from '../../state/hoot'
import { needingYou, projectPlaces } from '../../state/selectors'
import { useHoot } from '../../state/store'
import { useMessages } from '../../ui/messages'
import { GroupLabel, NeedsYouRow, PlaceRow } from '../../ui/rows'
import { linkText } from '../../ui/texts'
import { useColors } from '../../ui/theme'

/**
 * A computer, as the desktop's sidebar shows it: Needs you, while sessions
 * wait on the user; then its projects, with a row for each folder sessions
 * run in, a project's own and its worktrees.
 */
export default function Computer() {
  const t = useMessages()
  const { computer: id } = useLocalSearchParams<{ computer: string }>()
  const colors = useColors()
  const view = useHoot((state) => state.views[id])
  const [refreshing, setRefreshing] = useState(false)

  if (view === undefined) return <Stack.Screen options={{ title: '' }} />
  const needing = needingYou(view)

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
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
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
        {needing.length > 0 && <GroupLabel>{t.sidebar.needsYou}</GroupLabel>}
        {needing.map((session) => (
          <NeedsYouRow
            key={session.info.id}
            view={view}
            session={session}
            onPress={() => showSession(id, session.info.id)}
          />
        ))}
        {needing.length > 0 && <GroupLabel>{t.sidebar.projects}</GroupLabel>}
        {projectPlaces(view).flatMap(({ places }) =>
          places.map((place) => (
            <PlaceRow
              key={place.key}
              view={view}
              place={place}
              onPress={() => void openPlace(id, place)}
            />
          )),
        )}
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

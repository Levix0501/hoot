import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native'
import { formatAddress } from '../../../../src/shared/remote'
import { openRow } from '../../state/actions'
import { clientOf, reconnect } from '../../state/hoot'
import { chatRows, projectSections, type ListRow } from '../../state/selectors'
import { useHoot } from '../../state/store'
import { GroupTitle, Row } from '../../ui/rows'
import { LINK_TEXT } from '../../ui/texts'
import { useColors } from '../../ui/theme'

/** What the list shows, item by item: the title of a worktree, or a row. */
type Item =
  | { kind: 'worktree'; key: string; name: string; root: string; path: string; missing: boolean }
  | { kind: 'row'; key: string; row: ListRow; level: number }

interface Section {
  key: string
  title: string
  /** Where its `+` starts a session: a project's own folder, or the chats. */
  root: string | null
  data: Item[]
}

/**
 * A computer: its projects, each with the sessions of its own folder and
 * then its worktrees with theirs, and its chats, as the desktop's sidebar
 * shows another computer's.
 */
export default function Computer() {
  const { computer: id } = useLocalSearchParams<{ computer: string }>()
  const colors = useColors()
  const view = useHoot((state) => state.views[id])
  const [refreshing, setRefreshing] = useState(false)

  const sections = useMemo((): Section[] => {
    if (view === undefined) return []
    const projects = projectSections(view).map(({ project, groups }) => ({
      key: `project-${project.root}`,
      title: project.name,
      root: project.root,
      data: groups.flatMap((group): Item[] => {
        const rows = group.rows.map((row) => ({
          kind: 'row' as const,
          key: row.key,
          row,
          level: group.worktreePath === null ? 0 : 1,
        }))
        if (group.worktreePath === null) return rows
        return [
          {
            kind: 'worktree',
            key: group.key,
            name: group.name ?? '',
            root: project.root,
            path: group.worktreePath,
            missing: group.missing,
          },
          ...rows,
        ]
      }),
    }))
    const chats = chatRows(view).map((row) => ({
      kind: 'row' as const,
      key: row.key,
      row,
      level: 0,
    }))
    return [...projects, { key: 'chats', title: 'Chats', root: null, data: chats }]
  }, [view])

  if (view === undefined) return <Stack.Screen options={{ title: '' }} />
  const connected = view.link === 'connected'
  // Unknown until the computer lists them.
  const hasAgents = view.agents === null || view.agents.length > 0

  const newSession = (root: string | null, worktreePath: string | null) =>
    router.push({
      pathname: '/[computer]/new',
      params: {
        computer: id,
        ...(root === null ? {} : { root }),
        ...(worktreePath === null ? {} : { worktree: worktreePath }),
      },
    })

  // Paired anew at the address it was paired at.
  const repair = () => {
    const computer = useHoot.getState().computers.find((candidate) => candidate.id === id)
    router.push({
      pathname: '/pair',
      params: computer ? { address: formatAddress(computer) } : {},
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
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.key}
        contentInsetAdjustmentBehavior="automatic"
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListHeaderComponent={
          view.link === 'connected' ? undefined : (
            <View style={[styles.banner, { backgroundColor: colors.accent }]}>
              <Text style={[styles.bannerText, { color: colors.muted }]}>
                {LINK_TEXT[view.link]}
              </Text>
              {view.link === 'unpaired' && (
                <Pressable hitSlop={8} onPress={repair}>
                  <Text style={[styles.bannerAction, { color: colors.foreground }]}>Pair</Text>
                </Pressable>
              )}
            </View>
          )
        }
        renderSectionHeader={({ section }) => (
          <GroupTitle
            title={section.title}
            muted={section.root === null}
            // A chat needs an agent; a project has its Terminal at least.
            action={connected && (section.root !== null || hasAgents) ? 'plus' : undefined}
            onAction={() => newSession(section.root, null)}
          />
        )}
        renderItem={({ item }) =>
          item.kind === 'worktree' ? (
            <GroupTitle
              title={item.name}
              level={1}
              icon="git-branch"
              action={connected && !item.missing ? 'plus' : undefined}
              onAction={() => newSession(item.root, item.path)}
            />
          ) : (
            <Row
              name={item.row.name}
              level={item.level}
              state={item.row.state}
              onPress={() => void openRow(id, item.row.target)}
            />
          )
        }
      />
    </>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 10,
  },
  bannerText: { fontSize: 14 },
  bannerAction: { fontSize: 14, fontWeight: '600' },
})

import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { afterStart, startingSize } from '../../state/actions'
import type { ActionResult } from '../../state/computer-client'
import { clientOf } from '../../state/hoot'
import { useHoot } from '../../state/store'
import { Row } from '../../ui/rows'
import { Spinner } from '../../ui/spinner'
import { useColors } from '../../ui/theme'

/** What the list offers: one of the computer's agents, or its shell. */
type Choice = { key: string; name: string; agentId: string | null }

/**
 * Starts a session: of one of the computer's agents, its default first, in
 * a project's own folder or one of its worktrees, or in a chat; or, in a
 * folder, a Terminal session.
 */
export default function NewSession() {
  const params = useLocalSearchParams<{ computer: string; root?: string; worktree?: string }>()
  const colors = useColors()
  const agents = useHoot((state) => state.views[params.computer]?.agents ?? null)
  const [starting, setStarting] = useState<string | null>(null)
  const root = params.root ?? null
  const worktree = params.worktree ?? null

  const choices: Choice[] = [
    ...(agents ?? [])
      .toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((agent) => ({ key: agent.id, name: agent.name, agentId: agent.id })),
    ...(root === null ? [] : [{ key: 'terminal', name: 'Terminal', agentId: null }]),
  ]

  const start = async (choice: Choice) => {
    const client = clientOf(params.computer)
    if (client === undefined || starting !== null) return
    setStarting(choice.key)
    const size = startingSize()
    let result: ActionResult
    if (root === null) result = await client.newChat(choice.agentId!, size)
    else if (choice.agentId === null) result = await client.newTerminal(root, worktree, size)
    else result = await client.newSession(root, worktree, choice.agentId, size)
    setStarting(null)
    if (!result.ok) {
      afterStart(params.computer, result, 'Could not start a session.')
      return
    }
    router.back()
    afterStart(params.computer, result, '')
  }

  return (
    <>
      <Stack.Screen options={{ title: root === null ? 'New Chat' : 'New Session' }} />
      {agents === null ? (
        <View style={styles.center}>
          <Spinner size={16} color={colors.muted} />
        </View>
      ) : (
        <FlatList
          data={choices}
          keyExtractor={(choice) => choice.key}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Row
              name={item.name}
              icon={item.agentId === null ? 'square-terminal' : 'message-square'}
              onPress={() => void start(item)}
              trailing={starting === item.key ? <Spinner size={16} color={colors.muted} /> : null}
            />
          )}
        />
      )}
    </>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { paddingTop: 8 },
})

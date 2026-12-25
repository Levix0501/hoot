import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import type { ToolId } from '../../../../src/shared/tools'
import { agentTitle } from '../../remote/host'
import { afterStart, startingSize, useNextTab } from '../../state/actions'
import { clientOf } from '../../state/hoot'
import { useHoot } from '../../state/store'
import { AgentIcon } from '../../ui/agent-icon'
import { useMessages } from '../../ui/messages'
import { Row } from '../../ui/rows'
import { Spinner } from '../../ui/spinner'
import { useColors } from '../../ui/theme'

/** What the list offers: one of the computer's agents, or its shell. */
type Choice = { key: string; name: string; agentId: string | null; toolId: ToolId }

/**
 * Starts a session in a project's own folder or one of its worktrees: of one
 * of the computer's agents, its default first, or a Terminal session. Opened
 * from the tabs of a place's sessions, it hands them the session it started;
 * otherwise it shows the session.
 */
export default function NewSession() {
  const t = useMessages()
  const params = useLocalSearchParams<{
    computer: string
    root: string
    worktree?: string
    tabs?: string
  }>()
  const colors = useColors()
  const agents = useHoot((state) => state.views[params.computer]?.agents ?? null)
  const [starting, setStarting] = useState<string | null>(null)
  const worktree = params.worktree ?? null

  const choices: Choice[] = [
    ...(agents ?? [])
      .toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((agent) => ({
        key: agent.id,
        name: agentTitle(agent),
        agentId: agent.id,
        toolId: agent.harness,
      })),
    { key: 'terminal', name: t.sessions.terminal, agentId: null, toolId: 'shell' },
  ]

  const start = async (choice: Choice) => {
    const client = clientOf(params.computer)
    if (client === undefined || starting !== null) return
    setStarting(choice.key)
    const size = startingSize()
    const result =
      choice.agentId === null
        ? await client.newTerminal(params.root, worktree, size)
        : await client.newSession(params.root, worktree, choice.agentId, size)
    setStarting(null)
    if (!result.ok) {
      afterStart(params.computer, result, t.common.couldNotStartSession)
      return
    }
    if (params.tabs !== undefined) {
      useNextTab.setState({ sessionId: result.sessionId })
      router.back()
      return
    }
    router.back()
    afterStart(params.computer, result, '')
  }

  return (
    <>
      <Stack.Screen options={{ title: t.common.newSession }} />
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
              lead={<AgentIcon toolId={item.toolId} />}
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

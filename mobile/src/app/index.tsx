import { router } from 'expo-router'
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { sessionsSummary, type SessionState } from '../../../src/renderer/lib/session-state'
import { removeComputer } from '../state/hoot'
import { stateOf } from '../state/selectors'
import { useHoot, type ComputerView, type PairedComputer } from '../state/store'
import { addComputer } from '../ui/header-buttons'
import { Icon } from '../ui/icon'
import { Row } from '../ui/rows'
import { LINK_TEXT } from '../ui/texts'
import { useColors } from '../ui/theme'

/** A computer's light: how its connection goes, and once connected, its sessions' most pressing state. */
function lightOf(view: ComputerView | undefined): SessionState | null {
  if (view === undefined) return null
  switch (view.link) {
    case 'connecting':
      return 'starting'
    case 'connected': {
      const states = Object.values(view.sessions).map((session) => stateOf(view, session))
      return sessionsSummary(states)?.state ?? null
    }
    case 'offline':
      return 'offline'
    default:
      return 'error'
  }
}

function confirmRemove(computer: PairedComputer) {
  Alert.alert(`Remove ${computer.name}?`, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => removeComputer(computer.id) },
  ])
}

export default function Computers() {
  const colors = useColors()
  const loaded = useHoot((state) => state.loaded)
  const computers = useHoot((state) => state.computers)
  const views = useHoot((state) => state.views)

  return (
    <>
      {loaded && computers.length === 0 ? (
        <View style={styles.empty}>
          <Pressable
            onPress={addComputer}
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: colors.foreground, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={[styles.primaryText, { color: colors.background }]}>Add Computer</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={computers}
          keyExtractor={(computer) => computer.id}
          contentInsetAdjustmentBehavior="automatic"
          renderItem={({ item }) => {
            const view = views[item.id]
            const link = view?.link ?? 'connecting'
            return (
              <Row
                icon="monitor"
                name={view?.name ?? item.name}
                detail={link === 'connected' ? undefined : LINK_TEXT[link]}
                state={lightOf(view)}
                onPress={() =>
                  router.push({ pathname: '/[computer]', params: { computer: item.id } })
                }
                onLongPress={() => confirmRemove(item)}
                trailing={<Icon name="chevron-right" size={16} color={colors.faint} />}
              />
            )
          }}
        />
      )}
    </>
  )
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  primary: { paddingHorizontal: 20, height: 44, borderRadius: 10, justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '600' },
})

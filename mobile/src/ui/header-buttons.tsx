import { router } from 'expo-router'
import { Alert, Pressable, StyleSheet } from 'react-native'
import { clientOf } from '../state/hoot'
import { nameOf } from '../state/selectors'
import { useHoot } from '../state/store'
import { Icon, type IconName } from './icon'
import { useColors } from './theme'

function HeaderButton({ icon, onPress }: { icon: IconName; onPress(): void }) {
  const colors = useColors()
  return (
    <Pressable hitSlop={10} onPress={onPress} style={styles.button}>
      <Icon name={icon} size={22} color={colors.foreground} />
    </Pressable>
  )
}

export function addComputer(): void {
  router.push('/pair')
}

export function AddComputerButton() {
  return <HeaderButton icon="plus" onPress={addComputer} />
}

/** Closes a session that runs, once the user confirmed it, while its computer is connected. */
export function CloseSessionButton({ computer, session }: { computer: string; session: string }) {
  const view = useHoot((state) => state.views[computer])
  const shown = view?.sessions[session]
  if (view?.link !== 'connected' || shown === undefined || shown.info.status === 'exited')
    return null
  const confirm = () =>
    Alert.alert(nameOf(view, shown), undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Close',
        style: 'destructive',
        onPress: () => void clientOf(computer)?.closeSession(session),
      },
    ])
  return <HeaderButton icon="x" onPress={confirm} />
}

const styles = StyleSheet.create({
  button: { padding: 2 },
})

import { router } from 'expo-router'
import { Alert, Pressable, StyleSheet } from 'react-native'
import { clientOf } from '../state/hoot'
import { nameOf } from '../state/selectors'
import { useHoot } from '../state/store'
import { Icon, type IconName } from './icon'
import { useColors } from './theme'

function HeaderButton({
  icon,
  onPress,
  disabled = false,
}: {
  icon: IconName
  onPress(): void
  disabled?: boolean
}) {
  const colors = useColors()
  return (
    <Pressable
      hitSlop={10}
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled]}
    >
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

/**
 * Closes a session while its computer is connected: one that runs once the
 * user confirmed it, one that ended at once.
 */
export function CloseSessionButton({ computer, session }: { computer: string; session: string }) {
  const view = useHoot((state) => state.views[computer])
  const shown = view?.sessions[session]
  if (view === undefined || shown === undefined) return null
  const close = () => void clientOf(computer)?.closeSession(session)
  const confirm = () =>
    Alert.alert(nameOf(view, shown), undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Close', style: 'destructive', onPress: close },
    ])
  return (
    <HeaderButton
      icon="x"
      onPress={shown.info.status === 'exited' ? close : confirm}
      disabled={view.link !== 'connected'}
    />
  )
}

const styles = StyleSheet.create({
  button: { padding: 2 },
  disabled: { opacity: 0.4 },
})

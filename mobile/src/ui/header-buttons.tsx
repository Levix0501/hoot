import { router } from 'expo-router'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { messages } from '../../../src/shared/i18n/messages'
import { chooseComputer, clientOf, removeComputer } from '../state/hoot'
import { nameOf } from '../state/selectors'
import { useHoot, type PairedComputer } from '../state/store'
import { showIssue, startOver } from '../state/task-actions'
import { issueOfWorktree } from '../state/tasks'
import { choose } from './choose'
import { Icon, type IconName } from './icon'
import { useMessages } from './messages'
import { useColors } from './theme'

export function HeaderButton({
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

function confirmRemove(computer: PairedComputer, name: string) {
  const t = messages()
  Alert.alert(t.phone.removeTitle(name), undefined, [
    { text: t.common.cancel, style: 'cancel' },
    { text: t.common.remove, style: 'destructive', onPress: () => removeComputer(computer.id) },
  ])
}

/**
 * The home page's title: the name of the computer whose tasks it shows. A
 * tap lists the computers the phone paired with, to show another's tasks,
 * to add one, or to remove the one shown.
 */
export function HomeTitle() {
  const t = useMessages()
  const colors = useColors()
  const computers = useHoot((state) => state.computers)
  const views = useHoot((state) => state.views)
  const computer = computers[0]
  if (computer === undefined) return null
  const computerName = (paired: PairedComputer) => views[paired.id]?.name ?? paired.name
  const name = computerName(computer)
  const pick = () =>
    choose(
      [
        ...computers.map((paired) =>
          paired === computer ? `${computerName(paired)} ✓` : computerName(paired),
        ),
        t.computers.addComputerButton,
        t.phone.removeMenu(name),
      ],
      (index) => {
        const chosen = computers[index]
        if (chosen !== undefined) chooseComputer(chosen.id)
        else if (index === computers.length) addComputer()
        else confirmRemove(computer, name)
      },
      { destructive: computers.length + 1 },
    )
  return (
    <Pressable onPress={pick} hitSlop={8} style={styles.title}>
      <Text numberOfLines={1} style={[styles.titleText, { color: colors.foreground }]}>
        {name}
      </Text>
      <Icon name="chevron-down" size={14} color={colors.muted} strokeWidth={2.4} />
    </Pressable>
  )
}

/** On the home page, the computer's projects and chats. */
export function ProjectsButton() {
  const computer = useHoot((state) => state.computers[0]?.id)
  if (computer === undefined) return null
  return (
    <HeaderButton
      icon="folder"
      onPress={() => router.push({ pathname: '/[computer]', params: { computer } })}
    />
  )
}

/** On the home page, an issue written by hand. */
export function NewIssueButton() {
  const computer = useHoot((state) => state.computers[0]?.id)
  if (computer === undefined) return null
  return (
    <HeaderButton
      icon="square-pen"
      onPress={() => router.push({ pathname: '/[computer]/new-issue', params: { computer } })}
    />
  )
}

/** Starts a new conversation with the agent that writes issues. */
export function StartOverButton({ computer }: { computer: string }) {
  return <HeaderButton icon="rotate-ccw" onPress={() => startOver(computer)} />
}

/**
 * Closes a session while its computer is connected: one that runs once the
 * user confirmed it, one that ended at once.
 */
export function CloseSessionButton({ computer, session }: { computer: string; session: string }) {
  const t = useMessages()
  const view = useHoot((state) => state.views[computer])
  const shown = view?.sessions[session]
  if (view === undefined || shown === undefined) return null
  const close = () => void clientOf(computer)?.closeSession(session)
  const confirm = () =>
    Alert.alert(nameOf(view, shown), undefined, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.common.close, style: 'destructive', onPress: close },
    ])
  return (
    <HeaderButton
      icon="x"
      onPress={shown.info.status === 'exited' ? close : confirm}
      disabled={view.link !== 'connected'}
    />
  )
}

/**
 * A session's header buttons: the page of the issue its worktree was made
 * for, if it was made for one, and the × that closes the session.
 */
export function SessionButtons({ computer, session }: { computer: string; session: string }) {
  const issueId = useHoot((state) => {
    const view = state.views[computer]
    const info = view?.sessions[session]?.info
    if (view === undefined || info === undefined || info.chatId !== null) return null
    const issue = issueOfWorktree(view, info.projectRoot, info.worktreePath)
    return issue !== null && view.issues?.some((candidate) => candidate.id === issue) ? issue : null
  })
  return (
    <View style={styles.buttons}>
      {issueId !== null && (
        <HeaderButton icon="file-text" onPress={() => showIssue(computer, issueId)} />
      )}
      <CloseSessionButton computer={computer} session={session} />
    </View>
  )
}

const styles = StyleSheet.create({
  button: { padding: 2 },
  disabled: { opacity: 0.4 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 220 },
  titleText: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
})

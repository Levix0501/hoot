import { ActionSheetIOS, Alert, Platform } from 'react-native'
import { messages } from '../../../src/shared/i18n/messages'
import { ISSUE_PRIORITIES, type IssuePriority } from '../../../src/shared/issues'
import { agentTitle, type Agent, type RemoteProject } from '../remote/host'

/**
 * Menus that pick one of a few choices, as iOS shows them from the bottom
 * of the screen, and Android as a dialog.
 */
export function choose(
  options: string[],
  pick: (index: number) => void,
  { title, destructive }: { title?: string; destructive?: number } = {},
): void {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...options, messages().common.cancel],
        cancelButtonIndex: options.length,
        destructiveButtonIndex: destructive,
      },
      (index) => {
        if (index < options.length) pick(index)
      },
    )
    return
  }
  Alert.alert(title ?? '', undefined, [
    ...options.map((option, index) => ({
      text: option,
      style: index === destructive ? ('destructive' as const) : ('default' as const),
      onPress: () => pick(index),
    })),
    { text: messages().common.cancel, style: 'cancel' as const },
  ])
}

/** Picks one of a computer's agents. */
export function chooseAgent(agents: readonly Agent[], pick: (agent: Agent) => void): void {
  choose(
    agents.map((agent) => agentTitle(agent)),
    (index) => pick(agents[index]!),
  )
}

/** Picks one of a computer's projects. */
export function chooseProject(
  projects: readonly RemoteProject[],
  pick: (project: RemoteProject) => void,
): void {
  choose(
    projects.map((project) => project.name),
    (index) => pick(projects[index]!),
  )
}

/** The priorities in the order the desktop's menus list them: urgent first, none last. */
const PRIORITY_ORDER: IssuePriority[] = [
  ...ISSUE_PRIORITIES.filter((priority) => priority !== 0),
  0,
]

export function choosePriority(pick: (priority: IssuePriority) => void): void {
  choose(
    PRIORITY_ORDER.map((priority) => messages().issues.priorities[priority]),
    (index) => pick(PRIORITY_ORDER[index]!),
  )
}

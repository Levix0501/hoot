import { Stack, useLocalSearchParams } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getTool } from '../../../../../src/shared/tools'
import { agentTitle } from '../../../remote/host'
import { useHoot } from '../../../state/store'
import { resumeTask, setTaskAgent, startTask } from '../../../state/task-actions'
import { useTask } from '../../../state/tasks'
import { AgentIcon } from '../../../ui/agent-icon'
import { Icon } from '../../../ui/icon'
import { useMessages } from '../../../ui/messages'
import { Spinner } from '../../../ui/spinner'
import { AgentChip, PrimaryButton, PriorityIcon, StatusIcon } from '../../../ui/tasks'
import { useColors } from '../../../ui/theme'

function Property({ icon, label }: { icon: ReactNode; label: string }) {
  const colors = useColors()
  return (
    <View style={styles.property}>
      {icon}
      <Text numberOfLines={1} style={[styles.propertyText, { color: colors.foreground }]}>
        {label}
      </Text>
    </View>
  )
}

/**
 * An issue of a computer's: its title, its properties and its description;
 * at the foot, what starts the agent it is queued for, or resumes the one
 * whose session was closed.
 */
export default function IssuePage() {
  const t = useMessages()
  const { computer: computerId, issue: param } = useLocalSearchParams<{
    computer: string
    issue: string
  }>()
  const issueId = Number(param)
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const view = useHoot((state) => state.views[computerId])
  const task = useTask(computerId, issueId)
  const issue = view?.issues?.find((candidate) => candidate.id === issueId)
  if (view === undefined || issue === undefined) return <Stack.Screen options={{ title: '' }} />
  const connected = view.link === 'connected'
  const project = view.projects?.find((candidate) => candidate.id === issue.projectId)
  const queued = task?.queued ?? null
  const saved =
    task?.savedSessionId == null
      ? undefined
      : view.savedSessions.find((candidate) => candidate.id === task.savedSessionId)
  const agentName = (() => {
    if (queued !== null) {
      const listed = view.agents?.find((agent) => agent.id === queued.agent.id)
      return listed === undefined ? queued.agent.name : agentTitle(listed)
    }
    if (task?.agent == null) return null
    // The agent of the latest session kept in its worktree, open or not.
    const worktree = task.worktree?.path
    const latest = view.savedSessions
      .filter((session) => worktree !== undefined && session.worktreePath === worktree)
      .toSorted((a, b) => b.createdAt - a.createdAt)[0]
    const named = view.agents?.find((agent) => agent.id === latest?.agentId)
    return named === undefined ? getTool(task.agent.toolId).label : agentTitle(named)
  })()
  const sending = view.sending.includes(issueId)
  const agents = view.agents ?? []

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text selectable style={[styles.title, { color: colors.foreground }]}>
            {issue.title}
          </Text>
          <View style={styles.properties}>
            <Property
              icon={<StatusIcon status={issue.status} colors={colors} />}
              label={t.issues.statuses[issue.status]}
            />
            {issue.priority !== 0 && (
              <Property
                icon={<PriorityIcon priority={issue.priority} colors={colors} />}
                label={t.issues.priorities[issue.priority]}
              />
            )}
            {project !== undefined && (
              <Property
                icon={<Icon name="folder" size={14} color={colors.muted} />}
                label={project.name}
              />
            )}
            {agentName !== null && task?.agent != null && queued === null && (
              <Property
                icon={<AgentIcon toolId={task.agent.toolId} size={14} />}
                label={agentName}
              />
            )}
            {task?.worktree?.branch != null && (
              <Property
                icon={<Icon name="git-branch" size={14} color={colors.muted} />}
                label={task.worktree.branch}
              />
            )}
          </View>
          {issue.description.trim() !== '' && (
            <Text selectable style={[styles.description, { color: colors.foreground }]}>
              {issue.description.trim()}
            </Text>
          )}
        </ScrollView>
        {connected && queued !== null && (
          <View
            style={[
              styles.foot,
              { paddingBottom: insets.bottom + 12, borderTopColor: colors.border },
            ]}
          >
            <AgentChip
              agents={agents}
              agent={queued.agent}
              onChange={(agent) => void setTaskAgent(computerId, issueId, agent.id)}
            />
            <View style={styles.fill}>
              <PrimaryButton
                wide
                label={t.tasks.start}
                disabled={sending}
                onPress={() => void startTask(computerId, issueId, { show: true })}
                icon={
                  sending ? (
                    <Spinner size={14} color={colors.background} />
                  ) : (
                    <Icon
                      name="play"
                      size={12}
                      color={colors.background}
                      fill={colors.background}
                    />
                  )
                }
              />
            </View>
          </View>
        )}
        {connected && task?.sessionId === null && saved !== undefined && (
          <View
            style={[
              styles.foot,
              { paddingBottom: insets.bottom + 12, borderTopColor: colors.border },
            ]}
          >
            <View style={styles.fill}>
              <PrimaryButton
                wide
                label={t.sessions.resume}
                onPress={() => void resumeTask(computerId, saved.id)}
              />
            </View>
          </View>
        )}
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  properties: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 10 },
  property: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 220 },
  propertyText: { fontSize: 14, flexShrink: 1 },
  description: { fontSize: 15, lineHeight: 23 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})

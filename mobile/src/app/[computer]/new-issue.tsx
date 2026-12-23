import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import type { IssuePriority } from '../../../../src/shared/issues'
import type { RemoteProject } from '../../remote/host'
import { useHoot } from '../../state/store'
import { addToQueue } from '../../state/task-actions'
import { chooseAgent, chooseProject } from '../../ui/choose'
import { useMessages } from '../../ui/messages'
import { PrimaryButton, PriorityChip, ProjectChip } from '../../ui/tasks'
import { useColors } from '../../ui/theme'

/** How long a sheet takes to go, before another comes up. */
const SHEET_GONE_MS = 450

/**
 * An issue written by hand, for the computer's queue: its title and
 * description, its priority and project, and Add to queue, which asks for
 * the agent it waits for.
 */
export default function NewIssue() {
  const t = useMessages()
  const { computer: computerId } = useLocalSearchParams<{ computer: string }>()
  const colors = useColors()
  const view = useHoot((state) => state.views[computerId])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<IssuePriority>(0)
  const [projectId, setProjectId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const projects = view?.projects ?? []
  const agents = view?.agents ?? []
  const connected = view?.link === 'connected'

  const queue = (project: RemoteProject) =>
    chooseAgent(agents, (agent) => {
      setAdding(true)
      void addToQueue(
        computerId,
        { title, description, priority, projectId: project.id, branch: null },
        agent.id,
      ).then((issueId) => {
        setAdding(false)
        if (issueId !== null) router.back()
      })
    })

  const add = () => {
    const project = projects.find((candidate) => candidate.id === projectId)
    if (project !== undefined) {
      queue(project)
      return
    }
    chooseProject(projects, (chosen) => {
      setProjectId(chosen.id)
      setTimeout(() => queue(chosen), SHEET_GONE_MS)
    })
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder={t.issues.titlePlaceholder}
        placeholderTextColor={colors.faint}
        autoFocus
        style={[styles.title, { color: colors.foreground }]}
      />
      <TextInput
        value={description}
        onChangeText={setDescription}
        placeholder={t.issues.addDescription}
        placeholderTextColor={colors.faint}
        multiline
        style={[styles.description, { color: colors.foreground }]}
      />
      <View style={styles.foot}>
        <View style={styles.chips}>
          <PriorityChip priority={priority} onChange={setPriority} />
          <ProjectChip
            projects={projects}
            projectId={projectId}
            onChange={(project) => setProjectId(project.id)}
          />
        </View>
        <PrimaryButton
          label={t.tasks.addToQueue}
          onPress={add}
          disabled={!connected || adding || title.trim() === '' || agents.length === 0}
        />
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { padding: 16, gap: 4 },
  title: { fontSize: 20, fontWeight: '600', paddingVertical: 6 },
  description: {
    fontSize: 15,
    lineHeight: 21,
    minHeight: 60,
    paddingVertical: 4,
    textAlignVertical: 'top',
  },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
})

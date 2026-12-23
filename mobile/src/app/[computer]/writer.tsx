import { Stack, useLocalSearchParams } from 'expo-router'
import { useRef, type ComponentRef } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Agent, RemoteProject } from '../../remote/host'
import { useHoot } from '../../state/store'
import { changeCard, pickWriterProject, queueCard, say, stopSaying } from '../../state/task-actions'
import { newConversation, useWriter, type WriterCard, type WriterEntry } from '../../state/writer'
import { useKeyboardInset } from '../../terminal/controls'
import { AgentIcon } from '../../ui/agent-icon'
import { chooseAgent, chooseProject } from '../../ui/choose'
import { Icon } from '../../ui/icon'
import { Spinner } from '../../ui/spinner'
import { StartOverButton } from '../../ui/header-buttons'
import { useMessages } from '../../ui/messages'
import { Chip, Composer, PrimaryButton, PriorityChip, ProjectChip } from '../../ui/tasks'
import { useColors } from '../../ui/theme'

/**
 * The page's header: once something was said, a new conversation. Without
 * it, no button, as an empty one would still show its background on iOS.
 */
function headerOf(computerId: string, said: boolean) {
  return {
    headerRight: said ? () => <StartOverButton computer={computerId} /> : undefined,
  }
}

/** How long a sheet takes to go, before another comes up. */
const SHEET_GONE_MS = 450

/** An issue the agent wrote: its title, description and chips, and Add to queue. */
function Card({
  computerId,
  card,
  projects,
  agents,
}: {
  computerId: string
  card: WriterCard
  projects: readonly RemoteProject[]
  agents: readonly Agent[]
}) {
  const t = useMessages()
  const colors = useColors()
  const add = () => {
    const pickAgent = (projectId: number) =>
      chooseAgent(agents, (agent) => void queueCard(computerId, { ...card, projectId }, agent))
    if (card.projectId !== null) {
      pickAgent(card.projectId)
      return
    }
    chooseProject(projects, (project) => {
      changeCard(computerId, card.id, { projectId: project.id })
      setTimeout(() => pickAgent(project.id), SHEET_GONE_MS)
    })
  }
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}>
      <Text style={[styles.cardTitle, { color: colors.foreground }]}>{card.title}</Text>
      {card.description.trim() !== '' && (
        <Text numberOfLines={8} style={[styles.cardBody, { color: colors.muted }]}>
          {card.description.trim()}
        </Text>
      )}
      <View style={styles.cardFoot}>
        <View style={styles.chips}>
          {card.queued === null ? (
            <>
              <PriorityChip
                priority={card.priority}
                onChange={(priority) => changeCard(computerId, card.id, { priority })}
              />
              <ProjectChip
                projects={projects}
                projectId={card.projectId}
                onChange={(project) => changeCard(computerId, card.id, { projectId: project.id })}
              />
            </>
          ) : (
            <Chip
              icon={<Icon name="folder" size={13} color={colors.muted} />}
              label={projects.find((project) => project.id === card.projectId)?.name ?? ''}
            />
          )}
        </View>
        {card.queued === null ? (
          <PrimaryButton
            label={t.tasks.addToQueue}
            onPress={add}
            disabled={card.adding || agents.length === 0}
          />
        ) : (
          <View style={styles.queued}>
            <AgentIcon toolId={card.queued.harness} size={14} />
            <Icon name="check" size={15} color={colors.muted} />
          </View>
        )}
      </View>
    </View>
  )
}

function Entry({
  computerId,
  entry,
  projects,
  agents,
}: {
  computerId: string
  entry: WriterEntry
  projects: readonly RemoteProject[]
  agents: readonly Agent[]
}) {
  const colors = useColors()
  switch (entry.kind) {
    case 'user':
      return (
        <View style={[styles.bubble, { backgroundColor: colors.field }]}>
          <Text selectable style={[styles.text, { color: colors.foreground }]}>
            {entry.text}
          </Text>
        </View>
      )
    case 'agent':
      return (
        <View style={styles.said}>
          <Text selectable style={[styles.text, { color: colors.foreground }]}>
            {entry.text}
          </Text>
        </View>
      )
    case 'error':
      return (
        <View style={styles.said}>
          <Text selectable style={[styles.text, { color: colors.destructive }]}>
            {entry.text}
          </Text>
        </View>
      )
    case 'card':
      return <Card computerId={computerId} card={entry.card} projects={projects} agents={agents} />
  }
}

/**
 * The conversation with the agent that writes the computer's issues, as
 * the desktop's Tasks page has it: what was said, what the agent answered,
 * its issues, each of which goes to the queue for an agent, and the box at
 * the foot. Before anything is said, the project the next issue is about
 * can be picked over the box.
 */
export default function Writer() {
  const t = useMessages()
  const { computer: computerId } = useLocalSearchParams<{ computer: string }>()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [keyboardRef, keyboardInset] = useKeyboardInset()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const view = useHoot((state) => state.views[computerId])
  const conversation = useWriter((state) => state.conversations[computerId]) ?? emptyConversation
  const projects = view?.projects ?? []
  const agents = view?.agents ?? []
  const working = conversation.working !== null
  const empty = conversation.entries.length === 0 && !working
  const picked = projects.find((project) => project.id === conversation.projectId)

  return (
    <View
      ref={keyboardRef}
      style={[
        styles.screen,
        { paddingBottom: keyboardInset > 0 ? keyboardInset + 8 : insets.bottom + 8 },
      ]}
    >
      <Stack.Screen options={headerOf(computerId, !empty)} />
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
      >
        {conversation.entries.map((entry) => (
          <Entry
            key={entry.key}
            computerId={computerId}
            entry={entry}
            projects={projects}
            agents={agents}
          />
        ))}
        {working && (
          <View style={styles.working}>
            <Spinner size={14} color={colors.muted} />
          </View>
        )}
      </ScrollView>
      {empty && projects.length > 0 && (
        <View style={styles.tray}>
          <Chip
            icon={<Icon name="folder" size={13} color={colors.muted} />}
            label={picked?.name ?? t.common.project}
            onPress={() =>
              chooseProject(projects, (project) => pickWriterProject(computerId, project.id))
            }
          />
        </View>
      )}
      <Composer
        autoFocus={empty}
        working={working}
        onSend={(text) => void say(computerId, text)}
        onStop={() => stopSaying(computerId)}
      />
    </View>
  )
}

/** The conversation shown before the first thing is said. */
const emptyConversation = newConversation()

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 12, gap: 12, flexGrow: 1 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
  },
  said: { alignSelf: 'flex-start', maxWidth: '92%', paddingHorizontal: 4 },
  text: { fontSize: 15, lineHeight: 21 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 14, gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '600', lineHeight: 21 },
  cardBody: { fontSize: 14, lineHeight: 20 },
  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
  queued: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 4 },
  working: { alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 4 },
  tray: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 8 },
})

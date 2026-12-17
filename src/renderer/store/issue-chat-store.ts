import { create } from 'zustand'
import { agentsChecking, chatAgent, usableChatAgents } from '../../shared/chats'
import type {
  ChatActivity,
  ChatIssueText,
  ChatMedia,
  ChatMediaAttached,
  ChatMediaPick,
  ChatOutcome,
  ChatTurn,
} from '../../shared/issue-chat'
import { issueMediaNames } from '../../shared/issue-media'
import type { IssuePriority } from '../../shared/issues'
import type { Agent } from '../../shared/providers'
import type { CodingToolId } from '../../shared/tools'
import { api } from '../lib/api'
import { toast } from '../lib/toast'
import { useAppStore, type AppState } from './app-store'

/**
 * The All work page's chat: the conversation, the issues written in it, by
 * the agent picked to write them or by hand, and what is being written. The
 * agent runs in Hoot's main process; here its answers become entries and
 * cards. The conversation is kept for the next time Hoot opens, until a new
 * one is started.
 */

/** How issues are written: by the agent from what is said, or by hand. */
export type ChatMode = 'agent' | 'manual'

/** An issue being written by hand, before it is queued. */
export interface ManualIssue {
  title: string
  /** Markdown, with its pictures and videos in it (see `issueMediaReference`). */
  body: string
  priority: IssuePriority
}

const NO_MANUAL_ISSUE: ManualIssue = { title: '', body: '', priority: 0 }

/**
 * Where an issue of the chat's is: still being written with the agent,
 * confirmed and waiting for an agent of its own, or queued for that agent.
 * Nothing takes it from the queue yet.
 */
export type ChatCardStage = 'draft' | 'confirmed' | 'queued'

/** A part of an issue's card, which the card points out when the agent changed it. */
export type ChatCardField = 'title' | 'body' | 'priority' | 'media'

/** The agent an issue was queued for, as it was named when picked. */
export interface QueuedAgent {
  id: string
  name: string
  harness: CodingToolId
  providerId: string
}

/** An issue the chat's agent wrote, as its card shows it. */
export interface ChatCard {
  id: number
  title: string
  /** Its description, as Markdown. */
  body: string
  priority: IssuePriority
  /** The project it is about, as the agent or the user set it; `null` for none. */
  projectId: number | null
  media: ChatMedia[]
  stage: ChatCardStage
  agent: QueuedAgent | null
  /** How often the agent rewrote it; its card shows each rewrite afresh. */
  rev: number
  /** What the agent changed the last time, which the card points out. */
  changed: ChatCardField[]
}

/** A turn of the conversation, as it shows. */
export type ChatEntry =
  | { key: number; kind: 'you'; text: string; media: ChatMedia[] }
  | { key: number; kind: 'agent'; text: string }
  | { key: number; kind: 'card'; id: number }
  | { key: number; kind: 'error'; text: string }

/**
 * What is kept for the next time Hoot opens: what was picked, the
 * conversation, and what is being written: the message, what is attached
 * to it, and the issue written by hand.
 */
interface Kept {
  /** The id of the agent picked to write issues (see `chatWriter`); `null` for none picked. */
  writer: string | null
  mode: ChatMode
  /**
   * The project picked above the chat's box: the agent takes it for the
   * issue asked for next, unless what is said points elsewhere (see
   * `pickedProject`); an issue written by hand is about it, or the first
   * project while none was picked (see `chatProject`).
   */
  projectId: number | null
  conversation: string
  entries: ChatEntry[]
  cards: ChatCard[]
  /** The draft that what is said is about; none once it is confirmed. */
  active: number | null
  /** The message being written. */
  text: string
  /** What is attached to the message being written. */
  composing: ChatMedia[]
  manual: ManualIssue
}

const KEPT_KEY = 'hoot.all-work.chat'

const newConversation = (): string => crypto.randomUUID()

function readKept(): Kept {
  const fresh: Kept = {
    writer: null,
    mode: 'agent',
    projectId: null,
    conversation: newConversation(),
    entries: [],
    cards: [],
    active: null,
    text: '',
    composing: [],
    manual: NO_MANUAL_ISSUE,
  }
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null') as Partial<Kept> | null
    if (kept === null || typeof kept !== 'object') return fresh
    const manual = kept.manual
    return {
      writer: typeof kept.writer === 'string' ? kept.writer : null,
      mode: kept.mode === 'manual' ? 'manual' : 'agent',
      projectId: typeof kept.projectId === 'number' ? kept.projectId : null,
      conversation: typeof kept.conversation === 'string' ? kept.conversation : fresh.conversation,
      entries: Array.isArray(kept.entries) ? kept.entries : [],
      // Nothing is pointed out as just changed in a conversation read again.
      cards: Array.isArray(kept.cards) ? kept.cards.map((card) => ({ ...card, changed: [] })) : [],
      active: typeof kept.active === 'number' ? kept.active : null,
      text: typeof kept.text === 'string' ? kept.text : '',
      composing: Array.isArray(kept.composing) ? kept.composing : [],
      manual:
        typeof manual === 'object' && manual !== null
          ? { ...NO_MANUAL_ISSUE, ...manual }
          : NO_MANUAL_ISSUE,
    }
  } catch {
    // Nothing usable was kept.
    return fresh
  }
}

function keep(state: Kept): void {
  try {
    localStorage.setItem(
      KEPT_KEY,
      JSON.stringify({
        writer: state.writer,
        mode: state.mode,
        projectId: state.projectId,
        conversation: state.conversation,
        entries: state.entries,
        cards: state.cards,
        active: state.active,
        text: state.text,
        composing: state.composing,
        manual: state.manual,
      } satisfies Kept),
    )
  } catch {
    // Keeping it is a convenience.
  }
}

/** The agents that can write issues: the OpenCode ones of those a new chat can use, in their order. */
export function writerAgents(
  state: Pick<AppState, 'tools' | 'providers' | 'launchSettings'>,
): Agent[] {
  return usableChatAgents(state.tools, state.providers, state.launchSettings).filter(
    (agent) => agent.harness === 'opencode',
  )
}

/**
 * The agent that writes issues: the one picked while it can, else the
 * default agent where it is an OpenCode one, else the first that can;
 * `null` without any.
 */
export function chatWriter(
  picked: string | null,
  state: Pick<AppState, 'tools' | 'providers' | 'launchSettings'> = useAppStore.getState(),
): Agent | null {
  const agents = writerAgents(state)
  const marked = chatAgent(state.tools, state.providers, state.launchSettings)
  return (
    agents.find((agent) => agent.id === picked) ??
    agents.find((agent) => agent.id === marked?.id) ??
    agents[0] ??
    null
  )
}

/** Says that no agent can write issues, and opens the Agents page, where one is set up. */
function noWriter(): void {
  toast.error('Could not write the issue.', {
    description: 'Set up an OpenCode agent in the Agents page first.',
  })
  useAppStore.getState().showSettings('agents')
}

/**
 * The project of `projectId`, while it is one of this computer's; else the
 * first of them; `null` without any.
 */
export function chatProject(projectId: number | null): { id: number; root: string } | null {
  const { projects } = useAppStore.getState()
  return projects.find((project) => project.id === projectId) ?? projects[0] ?? null
}

/** `projectId` while it is one of this computer's projects; else `null`, as for none picked. */
export function pickedProject(
  projectId: number | null,
  projects: readonly { id: number }[] = useAppStore.getState().projects,
): number | null {
  return projects.some((project) => project.id === projectId) ? projectId : null
}

/**
 * What shows each copy in the window, by its id, for as long as the window
 * lasts: the attached file itself, or what Hoot gave of the copy; `null` for
 * one that cannot be shown.
 */
const mediaUrls = new Map<string, string | null>()
/** The copies being read from Hoot, by their ids. */
const mediaReads = new Set<string>()
const mediaListeners = new Set<() => void>()

/** Hears whenever a copy can be shown, or turned out not to be (see `chatMediaUrl`). */
export function subscribeChatMedia(listener: () => void): () => void {
  mediaListeners.add(listener)
  return () => mediaListeners.delete(listener)
}

/**
 * What shows a copy in the window: `undefined` until it is read (see
 * `loadChatMedia`), `null` where it cannot be shown.
 */
export function chatMediaUrl(id: string): string | null | undefined {
  return mediaUrls.get(id)
}

function setMediaUrl(id: string, url: string | null): void {
  mediaUrls.set(id, url)
  for (const listener of mediaListeners) listener()
}

/** Lets go of what showed copies that are gone. */
function forgetMediaUrls(media: ChatMedia[]): void {
  for (const { id } of media) {
    const url = mediaUrls.get(id)
    if (url) URL.revokeObjectURL(url)
    mediaUrls.delete(id)
  }
}

/** Reads a copy from Hoot to show it, once (see `chatMediaUrl`). */
export function loadChatMedia(media: ChatMedia): void {
  if (mediaUrls.has(media.id) || mediaReads.has(media.id)) return
  mediaReads.add(media.id)
  void api
    .readChatMedia(media.path)
    .catch(() => null)
    .then((bytes) => {
      mediaReads.delete(media.id)
      setMediaUrl(
        media.id,
        bytes === null ? null : URL.createObjectURL(new Blob([new Uint8Array(bytes)])),
      )
    })
}

/** Says what could not be attached, and why. */
function sayNotAttached(failed: ChatMediaAttached['failed']): void {
  const [first] = failed
  if (first === undefined) return
  if (failed.length === 1) {
    toast.error(`Could not attach ${first.name}.`, { description: first.message })
    return
  }
  toast.error(`Could not attach ${failed.length} items.`, {
    description: [...new Set(failed.map((one) => one.message))].join(' '),
  })
}

/** Every copy a conversation and its cards refer to, and the one being written has. */
function mediaOf(state: Pick<IssueChatState, 'entries' | 'cards' | 'composing'>): ChatMedia[] {
  return [
    ...state.entries.flatMap((entry) => (entry.kind === 'you' ? entry.media : [])),
    ...state.cards.flatMap((card) => card.media),
    ...state.composing,
  ]
}

export interface IssueChatState extends Kept {
  /** What the agent is doing, while it is, and since when. */
  work: { activity: ChatActivity; since: number } | null
  /** Files are being dragged over the page. */
  dragging: boolean
  /** The attachment shown large, over the window. */
  preview: ChatMedia | null
  /** The card whose menu of agents to queue it for is open. */
  picking: number | null
  /** How often the issue written by hand was started over; its editor starts over with it. */
  manualRev: number

  setWriter(id: string): void
  setMode(mode: ChatMode): void
  setText(text: string): void
  /** Picks the project above the chat's box (see `projectId`); the draft being talked about moves with it. */
  setProject(projectId: number): void
  /** Says the message being written to the agent, with what is attached; `false` where it could not be said. */
  send(): Promise<boolean>
  /** Says the last thing again, after the agent failed on it. */
  retry(): void
  stop(): void
  /** Starts a new conversation, with nothing of the last one left. */
  newConversation(): void
  /** Attaches files and folders dropped on the page or pasted. */
  attach(files: File[]): Promise<void>
  /** Attaches files and folders picked with an open dialog. */
  pick(pick: ChatMediaPick): Promise<void>
  detach(id: string): void
  setDragging(dragging: boolean): void
  showPreview(preview: ChatMedia | null): void
  edit(
    id: number,
    changes: Partial<Pick<ChatCard, 'title' | 'body' | 'priority' | 'projectId'>>,
  ): void
  /** Confirms a draft, and opens its menu of agents. */
  confirm(id: number): void
  editManual(changes: Partial<ManualIssue>): void
  /**
   * Queues the issue written by hand for an agent, as a queued card of the
   * conversation about the chat's project, and starts the issue written by
   * hand over empty. `false` where it could not be queued.
   */
  queueManual(agent: QueuedAgent): Promise<boolean>
  setPicking(id: number | null): void
  /** Queues an issue for an agent. Nothing takes it from the queue yet. */
  enqueue(id: number, agent: QueuedAgent): void
  setAgent(id: number, agent: QueuedAgent): void
  discard(id: number): void
}

const kept = readKept()
let nextKey = Math.max(0, ...kept.entries.map((entry) => entry.key)) + 1
let nextCard = Math.max(0, ...kept.cards.map((card) => card.id)) + 1

export const useIssueChat = create<IssueChatState>()((set, get) => {
  /** The draft being talked about, if any. */
  const activeDraft = (): ChatCard | null => {
    const { cards, active } = get()
    return cards.find((card) => card.id === active && card.stage === 'draft') ?? null
  }

  /** What the agent made of a turn, as entries and cards; `sent` is the draft as the turn had it. */
  function take(outcome: ChatOutcome, media: ChatMedia[], sent: ChatIssueText | null): void {
    const state = get()
    const draft = activeDraft()
    if (outcome.kind === 'issue') {
      const written: ChatIssueText = outcome.issue
      if (draft !== null) {
        const changed: ChatCardField[] = []
        if (written.title !== draft.title) changed.push('title')
        if (written.description.trim() !== draft.body.trim()) changed.push('body')
        if (written.priority !== draft.priority) changed.push('priority')
        if (media.length > 0) changed.push('media')
        set({
          cards: state.cards.map((card) =>
            card.id === draft.id
              ? {
                  ...card,
                  title: written.title,
                  body: written.description,
                  priority: written.priority,
                  // Moved to another project above the box meanwhile, it stays
                  // there, unless the agent moved it too.
                  projectId:
                    written.projectId === sent?.projectId ? card.projectId : written.projectId,
                  media: [...card.media, ...media],
                  rev: card.rev + 1,
                  changed,
                }
              : card,
          ),
          // The card comes to rest under what was said about it.
          entries: [
            ...state.entries.filter((entry) => !(entry.kind === 'card' && entry.id === draft.id)),
            { key: nextKey++, kind: 'card', id: draft.id },
          ],
        })
        return
      }
      const id = nextCard++
      set({
        cards: [
          ...state.cards,
          {
            id,
            title: written.title,
            body: written.description,
            priority: written.priority,
            projectId: written.projectId,
            media,
            stage: 'draft',
            agent: null,
            rev: 0,
            changed: [],
          },
        ],
        entries: [...state.entries, { key: nextKey++, kind: 'card', id }],
        active: id,
      })
      return
    }
    if (outcome.kind === 'reply') {
      set({
        // What was attached while a draft is talked about goes with that draft.
        cards:
          draft !== null && media.length > 0
            ? state.cards.map((card) =>
                card.id === draft.id
                  ? { ...card, media: [...card.media, ...media], changed: ['media'] }
                  : card,
              )
            : state.cards,
        entries: [...state.entries, { key: nextKey++, kind: 'agent', text: outcome.text }],
      })
    }
  }

  /** Adds what was attached to the message being written; a folder there already is not added again. */
  function compose(media: ChatMedia): void {
    const { composing } = get()
    const again =
      media.kind === 'folder' &&
      composing.some((other) => other.kind === 'folder' && other.path === media.path)
    if (!again) set({ composing: [...composing, media] })
  }

  /** One turn with the agent, from what was said to what comes of it. */
  async function run(text: string, media: ChatMedia[]): Promise<void> {
    const state = get()
    const draft = activeDraft()
    const writer = chatWriter(state.writer)
    if (writer === null) {
      set({
        entries: [
          ...state.entries,
          { key: nextKey++, kind: 'error', text: 'No OpenCode agent can write issues.' },
        ],
      })
      return
    }
    const { conversation } = state
    const sent: ChatIssueText | null =
      draft === null
        ? null
        : {
            title: draft.title,
            projectId: draft.projectId,
            priority: draft.priority,
            description: draft.body,
          }
    const turn: ChatTurn = {
      conversation,
      // While a draft is talked about, the project above the box is the draft's own.
      picked: draft === null ? pickedProject(state.projectId) : null,
      agentId: writer.id,
      text,
      draft: sent,
      attachments: [
        ...(draft?.media ?? []).map((attachment) => ({
          name: attachment.name,
          kind: attachment.kind,
          path: attachment.path,
          fresh: false,
        })),
        ...media.map((attachment) => ({
          name: attachment.name,
          kind: attachment.kind,
          path: attachment.path,
          fresh: true,
        })),
      ],
    }
    set({ work: { activity: { kind: 'thinking' }, since: Date.now() } })
    const answer = await api
      .sendIssueChat(turn)
      .catch((error: unknown) => ({ ok: false as const, message: String(error) }))
    // A new conversation was started meanwhile: this answer belongs to none.
    if (get().conversation !== conversation) return
    if (answer.ok) take(answer.value, media, sent)
    else
      set({ entries: [...get().entries, { key: nextKey++, kind: 'error', text: answer.message }] })
    set({ work: null })
  }

  /**
   * The project something is about, the chat's; where Hoot has none, one is
   * added first. `null` where none was added.
   */
  async function projectOrAdded(projectId: number | null): Promise<{ id: number } | null> {
    const project = chatProject(projectId)
    if (project !== null) return project
    // An issue is about one of Hoot's projects: one is added first.
    await useAppStore.getState().addProject()
    const added = chatProject(null)
    if (added !== null) get().setProject(added.id)
    return added
  }

  return {
    ...kept,
    work: null,
    dragging: false,
    preview: null,
    picking: null,
    manualRev: 0,

    setWriter(id) {
      set({ writer: id })
    },

    setMode(mode) {
      set({ mode })
    },

    setText(text) {
      set({ text })
    },

    setProject(projectId) {
      const draft = activeDraft()
      set({
        projectId,
        cards:
          draft === null
            ? get().cards
            : get().cards.map((card) => (card.id === draft.id ? { ...card, projectId } : card)),
      })
    },

    async send() {
      const text = get().text.trim()
      if (text === '' || get().work !== null) return false
      const app = useAppStore.getState()
      // Not before Hoot knows its agents, and not without one that can write.
      if (agentsChecking(app.tools, app.providers)) return false
      if (chatWriter(get().writer) === null) {
        noWriter()
        return false
      }
      if ((await projectOrAdded(activeDraft()?.projectId ?? get().projectId)) === null) {
        return false
      }
      const media = get().composing
      set({
        entries: [...get().entries, { key: nextKey++, kind: 'you', text, media }],
        text: '',
        composing: [],
      })
      void run(text, media)
      return true
    },

    retry() {
      const state = get()
      if (state.work !== null) return
      const said = state.entries.findLast((entry) => entry.kind === 'you')
      if (said === undefined || said.kind !== 'you') return
      set({ entries: state.entries.filter((entry) => entry.kind !== 'error') })
      void run(said.text, said.media)
    },

    stop() {
      api.stopIssueChat(get().conversation)
    },

    newConversation() {
      const state = get()
      if (state.work !== null) api.stopIssueChat(state.conversation)
      api.forgetIssueChat(state.conversation)
      const media = mediaOf(state)
      api.discardChatMedia(media.map((copy) => copy.path))
      forgetMediaUrls(media)
      set({
        conversation: newConversation(),
        entries: [],
        cards: [],
        active: null,
        work: null,
        text: '',
        composing: [],
        manual: NO_MANUAL_ISSUE,
        manualRev: state.manualRev + 1,
        preview: null,
        picking: null,
      })
    },

    async attach(files) {
      const failed: ChatMediaAttached['failed'] = []
      for (const file of files) {
        const saved = await api
          .saveChatMedia(file)
          .catch(() => ({ ok: false as const, message: 'It could not be read.' }))
        if (!saved.ok) {
          failed.push({ name: file.name, message: saved.message })
          continue
        }
        // A picture or a video is shown from the file itself, which is at hand.
        if (saved.value.kind === 'image' || saved.value.kind === 'video') {
          setMediaUrl(saved.value.id, URL.createObjectURL(file))
        }
        compose(saved.value)
      }
      sayNotAttached(failed)
    },

    async pick(pick) {
      const done = await api
        .pickChatMedia(pick)
        .catch((): ChatMediaAttached => ({ attached: [], failed: [] }))
      for (const media of done.attached) compose(media)
      sayNotAttached(done.failed)
    },

    detach(id) {
      const removed = get().composing.filter((media) => media.id === id)
      set({ composing: get().composing.filter((media) => media.id !== id) })
      api.discardChatMedia(removed.map((media) => media.path))
      forgetMediaUrls(removed)
    },

    setDragging(dragging) {
      if (get().dragging !== dragging) set({ dragging })
    },

    showPreview(preview) {
      set({ preview })
    },

    edit(id, changes) {
      set({
        cards: get().cards.map((card) =>
          card.id === id ? { ...card, ...changes, changed: [] } : card,
        ),
      })
    },

    confirm(id) {
      const state = get()
      set({
        cards: state.cards.map((card) =>
          card.id === id && card.stage === 'draft'
            ? { ...card, stage: 'confirmed', changed: [] }
            : card,
        ),
        active: state.active === id ? null : state.active,
        picking: id,
      })
    },

    editManual(changes) {
      set({ manual: { ...get().manual, ...changes } })
    },

    async queueManual(agent) {
      if (get().manual.title.trim() === '') return false
      const project = await projectOrAdded(get().projectId)
      if (project === null) return false
      const state = get()
      const written = state.manual
      if (written.title.trim() === '') return false
      const id = nextCard++
      set({
        cards: [
          ...state.cards,
          {
            id,
            title: written.title.trim(),
            body: written.body,
            priority: written.priority,
            projectId: project.id,
            // Its pictures and videos are in its description.
            media: [],
            stage: 'queued',
            agent,
            rev: 0,
            changed: [],
          },
        ],
        entries: [...state.entries, { key: nextKey++, kind: 'card', id }],
        manual: NO_MANUAL_ISSUE,
        manualRev: state.manualRev + 1,
      })
      return true
    },

    setPicking(id) {
      if (get().picking !== id) set({ picking: id })
    },

    enqueue(id, agent) {
      set({
        cards: get().cards.map((card) =>
          card.id === id && card.stage === 'confirmed' ? { ...card, stage: 'queued', agent } : card,
        ),
      })
    },

    setAgent(id, agent) {
      set({ cards: get().cards.map((card) => (card.id === id ? { ...card, agent } : card)) })
    },

    discard(id) {
      const state = get()
      set({
        cards: state.cards.filter((card) => card.id !== id),
        entries: state.entries.filter((entry) => !(entry.kind === 'card' && entry.id === id)),
        active: state.active === id ? null : state.active,
      })
    },
  }
})

/** The keeping to come, of what changed meanwhile, as typing changes it many times a second. */
let keeping: ReturnType<typeof setTimeout> | undefined
const KEEP_DELAY_MS = 300

function keepNow(): void {
  clearTimeout(keeping)
  keeping = undefined
  keep(useIssueChat.getState())
}

// Whatever of it changes is kept, a moment later, and at once as the window goes.
useIssueChat.subscribe((state, previous) => {
  if (
    state.writer !== previous.writer ||
    state.mode !== previous.mode ||
    state.text !== previous.text ||
    state.manual !== previous.manual ||
    state.projectId !== previous.projectId ||
    state.conversation !== previous.conversation ||
    state.entries !== previous.entries ||
    state.cards !== previous.cards ||
    state.active !== previous.active ||
    state.composing !== previous.composing
  ) {
    clearTimeout(keeping)
    keeping = setTimeout(keepNow, KEEP_DELAY_MS)
  }
})
window.addEventListener('pagehide', () => {
  if (keeping !== undefined) keepNow()
})

// A turn that was under way when the window last closed is not waited for.
api.stopIssueChat(kept.conversation)

// The pictures and videos of issues no description needs go, but those of
// the issue written by hand and of the cards, which only the window keeps.
api.tidyIssueMedia(
  [kept.manual.body, ...kept.cards.map((card) => card.body)]
    // What was kept is not checked.
    .filter((body): body is string => typeof body === 'string')
    .flatMap(issueMediaNames),
)

// What the agent is doing goes to the conversation it is doing it in.
api.onIssueChatActivity((conversation, activity) => {
  const state = useIssueChat.getState()
  if (state.conversation !== conversation || state.work === null) return
  useIssueChat.setState({ work: { ...state.work, activity } })
})

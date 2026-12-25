import { create } from 'zustand'
import { agentsChecking, chatAgent, usableChatAgents } from '../../shared/chats'
import { messages } from '../../shared/i18n/messages'
import type {
  ChatActivity,
  ChatIssueText,
  ChatMedia,
  ChatMediaAttached,
  ChatMediaPick,
  ChatOutcome,
  ChatTurn,
} from '../../shared/issue-chat'
import {
  issueMediaMarkdown,
  issueMediaNames,
  issueMediaPathType,
  withMediaAtEnd,
  withMediaKept,
} from '../../shared/issue-media'
import { isIssueBranchName } from '../../shared/issue-worktrees'
import type { IssuePriority } from '../../shared/issues'
import type { Agent } from '../../shared/providers'
import { api } from '../lib/api'
import { toast } from '../lib/toast'
import { useAppStore, type AppState } from './app-store'
import { useWorkQueue, type QueuedAgent } from './work-queue-store'

export type { QueuedAgent }

/**
 * The Tasks page's chat: the conversation, the issues written in it, by
 * the agent picked to write them or by hand, and what is being written. The
 * agent runs in Hoot's main process; here its answers become entries and
 * cards. An issue added to the queue becomes one of Hoot's issues and leaves
 * the chat for the queue (see `useWorkQueue`). The conversation is kept for
 * the next time Hoot opens, until a new one is started, as one is once the
 * last issue written in it went to the queue.
 */

/** A way of writing issues: with the agent, from what is said to it, or by hand. */
export type ChatWay = 'agent' | 'manual'

/** An issue being written by hand, before it is queued. */
export interface ManualIssue {
  title: string
  /** Markdown, with its pictures and videos in it (see `issueMediaReference`). */
  body: string
  priority: IssuePriority
}

const NO_MANUAL_ISSUE: ManualIssue = { title: '', body: '', priority: 0 }

/**
 * Where an issue of the chat's is: still being written with the agent, or
 * confirmed and waiting to be added to the queue for an agent.
 */
export type ChatCardStage = 'draft' | 'confirmed'

/** A part of an issue's card, which the card points out when the agent changed it. */
export type ChatCardField = 'title' | 'body' | 'priority' | 'media'

/**
 * What lands an issue added to the queue there: applies `commit`, which
 * takes it off the page and lists it in the queue, as the page shows that.
 */
export type QueueLanding = (issueId: number, commit: () => void) => void

const landAtOnce: QueueLanding = (_issueId, commit) => commit()

/** An issue the chat's agent wrote, as its card shows it. */
export interface ChatCard {
  id: number
  title: string
  /** Its description, as Markdown. */
  body: string
  priority: IssuePriority
  /** The project it is about, as the agent or the user set it; `null` for none. */
  projectId: number | null
  /**
   * The branch its worktree is to be made on, as the agent named it, which
   * the card does not show (see `Issue.branch`); `null` for none.
   */
  branch: string | null
  /**
   * What is attached to it apart from its description, which shows its
   * pictures and videos (see `inlineMedia`): other files, and folders.
   */
  media: ChatMedia[]
  stage: ChatCardStage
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
  /**
   * The project picked above the chat's box, or on the issue written by
   * hand, which shares it: the agent takes it for the issue asked for next,
   * unless what is said points elsewhere (see `pickedProject`); an issue
   * written by hand is about it.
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

/** The key the chat was first kept under, from when the page was called All work. */
const KEPT_KEY = 'hoot.all-work.chat'

const newConversation = (): string => crypto.randomUUID()

function readKept(): Kept {
  const fresh: Kept = {
    writer: null,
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
      projectId: typeof kept.projectId === 'number' ? kept.projectId : null,
      conversation: typeof kept.conversation === 'string' ? kept.conversation : fresh.conversation,
      entries: Array.isArray(kept.entries) ? kept.entries : [],
      cards: Array.isArray(kept.cards)
        ? kept.cards.map((card) => ({
            ...card,
            // None for a card kept before cards had one, or one of no use.
            branch:
              typeof card.branch === 'string' && isIssueBranchName(card.branch)
                ? card.branch
                : null,
            // A card marked queued before the queue was there never reached it.
            stage: card.stage === 'draft' ? 'draft' : 'confirmed',
            // Nothing is pointed out as just changed in a conversation read again.
            changed: [],
          }))
        : [],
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

/** The agents that can write issues: those a new chat can use, in their order. */
export function writerAgents(
  state: Pick<AppState, 'tools' | 'providers' | 'launchSettings'>,
): Agent[] {
  return usableChatAgents(state.tools, state.providers, state.launchSettings)
}

/**
 * The agent that writes issues: the one picked while it can, else the
 * default agent where it can, else the first that can; `null` without any.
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
  toast.error(messages().tasks.couldNotWrite, {
    description: messages().common.setUpAgentFirst,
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
 * What shows each file attached in the window, by its id, for as long as the
 * window lasts: the file as it was attached, or what Hoot read of it; `null`
 * for one that cannot be shown.
 */
const mediaUrls = new Map<string, string | null>()
/** The files attached being read from Hoot, by their ids. */
const mediaReads = new Set<string>()
const mediaListeners = new Set<() => void>()
/**
 * The thumbnail of each file attached, as the `data:` URL Hoot made it as,
 * by its id, for as long as the window lasts; `null` for none.
 */
const thumbnails = new Map<string, string | null>()
/** The thumbnails being made, by the ids of their files. */
const thumbnailsMaking = new Set<string>()

/**
 * Hears whenever a file attached can be shown, or turned out not to be (see
 * `chatMediaUrl`), and whenever its thumbnail is made (see `chatThumbnail`).
 */
export function subscribeChatMedia(listener: () => void): () => void {
  mediaListeners.add(listener)
  return () => mediaListeners.delete(listener)
}

/**
 * What shows a file attached in the window: `undefined` until it is read
 * (see `loadChatMedia`), `null` where it cannot be shown.
 */
export function chatMediaUrl(id: string): string | null | undefined {
  return mediaUrls.get(id)
}

function setMediaUrl(id: string, url: string | null): void {
  mediaUrls.set(id, url)
  for (const listener of mediaListeners) listener()
}

/** Lets go of what showed files no longer attached. */
function forgetMediaUrls(media: ChatMedia[]): void {
  for (const { id } of media) {
    const url = mediaUrls.get(id)
    if (url) URL.revokeObjectURL(url)
    mediaUrls.delete(id)
    thumbnails.delete(id)
    thumbnailsMaking.delete(id)
  }
}

/**
 * The thumbnail of a file attached (see `loadChatThumbnail`): `undefined`
 * until Hoot made it, `null` for none.
 */
export function chatThumbnail(id: string): string | null | undefined {
  return thumbnails.get(id)
}

/** Has Hoot make a file's thumbnail, once (see `chatThumbnail`). */
export function loadChatThumbnail(media: ChatMedia): void {
  if (thumbnails.has(media.id) || thumbnailsMaking.has(media.id)) return
  thumbnailsMaking.add(media.id)
  void api
    .chatMediaThumbnail(media.path)
    .catch(() => null)
    .then((url) => {
      // Not for a file no longer attached meanwhile.
      if (!thumbnailsMaking.delete(media.id)) return
      thumbnails.set(media.id, url)
      for (const listener of mediaListeners) listener()
    })
}

/** Reads a file attached from Hoot to show it, once (see `chatMediaUrl`). */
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
    toast.error(messages().tasks.couldNotAttach(first.name), { description: first.message })
    return
  }
  toast.error(messages().tasks.couldNotAttachItems(failed.length), {
    description: [...new Set(failed.map((one) => one.message))].join(messages().common.sentenceGap),
  })
}

/** Every file attached in a conversation and its cards, and in the message being written. */
function mediaOf(state: Pick<IssueChatState, 'entries' | 'cards' | 'composing'>): ChatMedia[] {
  return [
    ...state.entries.flatMap((entry) => (entry.kind === 'you' ? entry.media : [])),
    ...state.cards.flatMap((card) => card.media),
    ...state.composing,
  ]
}

/**
 * Of the files the chat no longer needs, those that no issue needs either:
 * an issue added to the queue from the chat names the files attached to it
 * by their paths (see `issueDescription`).
 */
function unneeded(media: readonly ChatMedia[]): ChatMedia[] {
  const descriptions = useAppStore.getState().issues.map((issue) => issue.description)
  return media.filter((file) => !descriptions.some((text) => text.includes(file.path)))
}

/**
 * Whether a description shows a picture or a video attached in the chat,
 * from its path: one the window shows, by the extension of its name.
 */
const shownInDescription = (media: ChatMedia): boolean =>
  (media.kind === 'image' || media.kind === 'video') && issueMediaPathType(media.path) !== null

/** A file's name as Markdown shows it: without what Markdown would take for a mark. */
const markdownName = (name: string): string => name.replace(/[\\`*_[\]<>]/g, '\\$&')

/** A path as code, whatever backticks it holds. */
const codeSpan = (text: string): string =>
  text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``

/**
 * How a description shows the pictures and videos among `media`, from
 * their paths, as if they had been dropped into it, in their order; the
 * rest stays attached: other files, folders, and what the window does not
 * show.
 */
function inlineMedia(media: readonly ChatMedia[]): { shown: string[]; attached: ChatMedia[] } {
  const shown: string[] = []
  const attached: ChatMedia[] = []
  for (const item of media) {
    if (shownInDescription(item)) shown.push(issueMediaMarkdown(item.path, markdownName(item.name)))
    else attached.push(item)
  }
  return { shown, attached }
}

/**
 * The description of the issue a card becomes, which its agent works from:
 * the card's own, with its pictures and videos, then what else was attached
 * to it, by its path, which the agent can read: where it is, or, for a file
 * pasted, the copy the chat keeps of it. A picture or a video still
 * attached, as on a card kept from before they went into the description,
 * goes into it.
 */
function issueDescription(card: ChatCard): string {
  const { shown, attached } = inlineMedia(card.media)
  const listed = attached.map((media) => `- ${markdownName(media.name)}: ${codeSpan(media.path)}`)
  return [card.body.trim(), ...shown, listed.join('\n')].filter((part) => part !== '').join('\n\n')
}

export interface IssueChatState extends Kept {
  /** What the agent is doing, while it is, and since when. */
  work: { activity: ChatActivity; since: number } | null
  /**
   * Where the files being dragged over the page would go, while they are:
   * into the issue written by hand, or to the message to the agent.
   */
  dragging: ChatWay | null
  /**
   * The way of writing issues a press or the keyboard last went into, until
   * either went elsewhere (see `useWayInUse`).
   */
  using: ChatWay | null
  /** The way of writing issues last used. */
  lastUsed: ChatWay | null
  /** The attachment shown large, over the window. */
  preview: ChatMedia | null
  /** The card whose menu of agents to queue it for is open. */
  picking: number | null
  /** How often the issue written by hand was started over; its editor starts over with it. */
  manualRev: number
  /**
   * The project, by its root, whose Tasks page shows the chat in place of its
   * list; `null` while none does. There is one chat, so one page shows it.
   */
  shownIn: string | null

  setWriter(id: string): void
  setUsing(way: ChatWay | null): void
  setText(text: string): void
  /** Picks the project above the chat's box (see `projectId`); the draft being talked about moves with it. */
  setProject(projectId: number): void
  /** Says the message being written to the agent, with what is attached; `false` where it could not be said. */
  send(): Promise<boolean>
  /** Says the last thing again, after the agent failed on it. */
  retry(): void
  stop(): void
  /**
   * Starts a new conversation, with nothing of the last one left, nor of
   * the message being written; the issue written by hand stays.
   */
  newConversation(): void
  /** Attaches files and folders dropped on the page or pasted. */
  attach(files: File[]): Promise<void>
  /** Attaches files and folders picked with an open dialog. */
  pick(pick: ChatMediaPick): Promise<void>
  detach(id: string): void
  setDragging(dragging: ChatWay | null): void
  showPreview(preview: ChatMedia | null): void
  edit(
    id: number,
    changes: Partial<Pick<ChatCard, 'title' | 'body' | 'priority' | 'projectId'>>,
  ): void
  /** Confirms a draft, and opens its menu of agents. */
  confirm(id: number): void
  editManual(changes: Partial<ManualIssue>): void
  /**
   * Adds the issue written by hand to the queue for an agent: it becomes an
   * issue of the chat's project, to do, and it starts over empty as `land`
   * lists it in the queue, the list showing. `false` where it was not added.
   */
  queueManual(agent: QueuedAgent, land?: QueueLanding): Promise<boolean>
  setPicking(id: number | null): void
  /**
   * Shows the chat on the Tasks page of a project, by its root, or with
   * `null`, the lists alone. What is written next is about that project,
   * unless a conversation is under way.
   */
  showIn(root: string | null): void
  /**
   * Adds a confirmed card's issue to the queue for an agent: it becomes an
   * issue of its project, to do, and leaves the conversation as `land`
   * lists it in the queue; a new conversation starts once no other issue
   * written in it is left there, and the list shows. `false` where it was not
   * added.
   */
  enqueue(id: number, agent: QueuedAgent, land?: QueueLanding): Promise<boolean>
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

  /**
   * What the agent made of a turn, as entries and cards; `sent` is the draft
   * as the turn had it. The pictures and videos attached to the turn go into
   * the card's description, at its end (see `inlineMedia`), and those the
   * draft showed stay there, whatever the agent left out (see
   * `withMediaKept`).
   */
  function take(outcome: ChatOutcome, media: ChatMedia[], sent: ChatIssueText | null): void {
    if (outcome.kind === 'stopped') return
    // Attached while no issue is talked about and none is written, it stays with what was said.
    const placed =
      outcome.kind === 'issue' || activeDraft() !== null
        ? inlineMedia(media)
        : { shown: [], attached: media }
    const state = get()
    const draft = activeDraft()
    if (outcome.kind === 'issue') {
      const written: ChatIssueText = outcome.issue
      const body = withMediaAtEnd(
        sent === null ? written.description : withMediaKept(sent.description, written.description),
        placed.shown,
      )
      if (draft !== null) {
        const changed: ChatCardField[] = []
        if (written.title !== draft.title) changed.push('title')
        if (body.trim() !== draft.body.trim()) changed.push('body')
        if (written.priority !== draft.priority) changed.push('priority')
        if (placed.attached.length > 0) changed.push('media')
        set({
          cards: state.cards.map((card) =>
            card.id === draft.id
              ? {
                  ...card,
                  title: written.title,
                  body,
                  priority: written.priority,
                  // Without one written, it keeps the one it had.
                  branch: written.branch ?? card.branch,
                  // Moved to another project above the box meanwhile, it stays
                  // there, unless the agent moved it too.
                  projectId:
                    written.projectId === sent?.projectId ? card.projectId : written.projectId,
                  media: [...card.media, ...placed.attached],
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
            body,
            priority: written.priority,
            projectId: written.projectId,
            branch: written.branch,
            media: placed.attached,
            stage: 'draft',
            rev: 0,
            changed: [],
          },
        ],
        entries: [...state.entries, { key: nextKey++, kind: 'card', id }],
        active: id,
      })
      return
    }
    const { shown, attached } = placed
    set({
      // What was attached while a draft is talked about goes with that draft.
      cards:
        draft !== null && media.length > 0
          ? state.cards.map((card) =>
              card.id === draft.id
                ? {
                    ...card,
                    body: withMediaAtEnd(card.body, shown),
                    media: [...card.media, ...attached],
                    // Its description starts over with what it shows now.
                    rev: shown.length > 0 ? card.rev + 1 : card.rev,
                    changed: [
                      ...(shown.length > 0 ? (['body'] as const) : []),
                      ...(attached.length > 0 ? (['media'] as const) : []),
                    ],
                  }
                : card,
            )
          : state.cards,
      entries: [...state.entries, { key: nextKey++, kind: 'agent', text: outcome.text }],
    })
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
          { key: nextKey++, kind: 'error', text: messages().tasks.noWriter },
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
            branch: draft.branch,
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
   * Starts a new conversation, with nothing of the last one left; with
   * `writing`, it keeps the message being written and what is attached to
   * it. The issue written by hand is kept either way, as it is no part of
   * the conversation. Files Hoot kept that the conversation no longer needs
   * go, but those an issue does (see `unneeded`).
   */
  function startOver(writing: boolean): void {
    const state = get()
    if (state.work !== null) api.stopIssueChat(state.conversation)
    api.forgetIssueChat(state.conversation)
    const gone = mediaOf(writing ? { ...state, composing: [] } : state)
    api.discardChatMedia(unneeded(gone).map((file) => file.path))
    forgetMediaUrls(gone)
    set({
      conversation: newConversation(),
      entries: [],
      cards: [],
      active: null,
      work: null,
      preview: null,
      picking: null,
      ...(writing ? {} : { text: '', composing: [] }),
    })
  }

  /** The cards and the issue written by hand being added to the queue. */
  const adding = new Set<number | 'manual'>()

  /**
   * Takes a card whose issue went to the queue out of the conversation, and
   * once no other issue written in it is left there, and the agent is not
   * at work, the conversation with it.
   */
  function leave(id: number): void {
    const state = get()
    // Gone already, as with a conversation started over meanwhile.
    if (!state.cards.some((card) => card.id === id)) return
    if (state.work === null && state.cards.every((card) => card.id === id)) {
      startOver(true)
      return
    }
    set({
      cards: state.cards.filter((card) => card.id !== id),
      entries: state.entries.filter((entry) => !(entry.kind === 'card' && entry.id === id)),
      active: state.active === id ? null : state.active,
      picking: state.picking === id ? null : state.picking,
    })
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
    dragging: null,
    using: null,
    lastUsed: null,
    preview: null,
    picking: null,
    manualRev: 0,
    shownIn: null,

    setWriter(id) {
      set({ writer: id })
    },

    setUsing(way) {
      const { using, lastUsed } = get()
      if (way !== using) set({ using: way, lastUsed: way ?? lastUsed })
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
      startOver(false)
      // About the project whose tab shows it again.
      get().showIn(get().shownIn)
    },

    async attach(files) {
      const failed: ChatMediaAttached['failed'] = []
      for (const file of files) {
        const saved = await api
          .saveChatMedia(file)
          .catch(() => ({ ok: false as const, message: messages().tasks.couldNotRead }))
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

    showIn(root) {
      const { entries, work } = get()
      const project = useAppStore.getState().projects.find((candidate) => candidate.root === root)
      const talking = entries.length > 0 || work !== null
      set({ shownIn: root, ...(talking || !project ? {} : { projectId: project.id }) })
    },

    async queueManual(agent, land = landAtOnce) {
      if (get().manual.title.trim() === '' || adding.has('manual')) return false
      adding.add('manual')
      try {
        const project = await projectOrAdded(get().projectId)
        if (project === null) return false
        const written = get().manual
        const title = written.title.trim()
        if (title === '') return false
        const issue = await useAppStore.getState().addIssue({
          projectId: project.id,
          title,
          // Its pictures and videos are the issue's already.
          description: written.body,
          status: 'todo',
          priority: written.priority,
        })
        if (issue === null) return false
        land(issue.id, () => {
          useWorkQueue.getState().enqueue(issue.id, agent)
          set({ manual: NO_MANUAL_ISSUE, manualRev: get().manualRev + 1, shownIn: null })
        })
        return true
      } finally {
        adding.delete('manual')
      }
    },

    setPicking(id) {
      if (get().picking !== id) set({ picking: id })
    },

    async enqueue(id, agent, land = landAtOnce) {
      const card = get().cards.find((candidate) => candidate.id === id)
      if (card === undefined || card.stage !== 'confirmed' || adding.has(id)) return false
      const projectId = pickedProject(card.projectId)
      const title = card.title.trim()
      if (projectId === null || title === '') return false
      adding.add(id)
      try {
        const issue = await useAppStore.getState().addIssue({
          projectId,
          title,
          description: issueDescription(card),
          status: 'todo',
          priority: card.priority,
          branch: card.branch,
        })
        if (issue === null) return false
        land(issue.id, () => {
          useWorkQueue.getState().enqueue(issue.id, agent)
          leave(id)
          // Once the conversation is over, the list shows again.
          if (get().entries.length === 0) set({ shownIn: null })
        })
        return true
      } finally {
        adding.delete(id)
      }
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

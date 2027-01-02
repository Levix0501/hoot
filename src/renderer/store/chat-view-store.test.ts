import type { Terminal } from '@xterm/xterm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ChatViewAnswer,
  ChatViewEvent,
  ChatViewNotice,
  ChatViewRetraction,
  ChatViewRow,
  ChatViewSendResult,
  ChatViewStatus,
  ChatViewTool,
} from '../../shared/chat-view'
import { claudeItems } from '../../shared/claude-conversation'
import type { ChatViewState } from '../../shared/ipc'
import type { TerminalNotices } from '../terminal/terminal-notices'

/** The input box of the session's agent, what it does with what is sent, and what it has yet to read as it is stopped. */
const box = {
  text: '' as string | null,
  takes: true,
  sends: 'sent' as ChatViewSendResult,
  unread: '',
  /** What comes of it as it is stopped. */
  stops: () => {},
  goesBack: true,
}
let tell: (sessionId: string, events: ChatViewEvent[]) => void = () => {}
let listed: Promise<Record<string, ChatViewState>> = Promise.resolve({})

/** Where the files dropped on the chat or pasted there are; one pasted is in none. */
const paths: Record<string, string> = { 'shot.png': '/me/a shot.png', 'app.ts': '/me/app.ts' }

const api = {
  droppedPathQuoting: 'posix',
  pathForFile: (file: File) => paths[file.name] ?? '',
  addChatViewPicture: vi.fn<
    (sessionId: string, type: string, bytes: Uint8Array) => Promise<string>
  >(async () => '/work/.hoot/tmp/media/pasted-1.png'),
  listChatViews: () => listed,
  onChatViewEvents: (listener: typeof tell) => {
    tell = listener
  },
  openChatView: vi.fn<(sessionId: string, rows: number) => void>(),
  closeChatView: vi.fn<(sessionId: string) => void>(),
  getChatViewDraft: async () => box.text,
  setChatViewDraft: async (_sessionId: string, text: string) => {
    if (box.takes) box.text = text
    return box.takes
  },
  sendChatViewMessage: vi.fn<
    (sessionId: string, text: string, how?: string) => Promise<ChatViewSendResult>
  >(async () => box.sends),
  steerChatViewMessage: vi.fn<
    (sessionId: string, text: string) => Promise<'sent' | 'queued' | 'refused'>
  >(async () => 'sent'),
  retractChatViewMessage: vi.fn<(sessionId: string, text: string) => Promise<ChatViewRetraction>>(
    async () => ({ isBack: true, rest: '' }),
  ),
  stopChatView: vi.fn<(sessionId: string) => Promise<string>>(async () => {
    box.stops()
    return box.unread
  }),
  rewindChatView: vi.fn<(sessionId: string, before: string) => Promise<boolean>>(
    async () => box.goesBack,
  ),
  answerChatView: vi.fn<(sessionId: string, askId: number, answer: ChatViewAnswer) => void>(),
  editChatViewPlan: vi.fn<(sessionId: string, askId: number, plan: string) => void>(),
}
const toast = {
  error: vi.fn<(title: string, options: object) => void>(),
  info: vi.fn<(title: string) => void>(),
}

/** What follows the terminal of the session, and tells what its agent warns of there. */
const watch = { follow: vi.fn<(tool: ChatViewTool | null) => void>(), stop: vi.fn<() => void>() }
let warnInTerminal: (notices: TerminalNotices) => void = () => {}

vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({ toast }))
vi.mock('../terminal/terminal-notices', () => ({
  watchNotices: (_terminal: Terminal, told: typeof warnInTerminal) => {
    warnInTerminal = told
    return watch
  },
}))

const execCommand = vi.fn<(command: string, showUi: boolean, value: string) => void>()
vi.stubGlobal('document', { querySelector: () => null, execCommand })

const {
  addChatFiles,
  answerChat,
  awaitsChat,
  editPlan,
  forgetChat,
  hasEarlier,
  isAsRewound,
  keptChats,
  planDraft,
  rewindChat,
  seedStartingChat,
  sendChatMessage,
  sendWaitingNow,
  setChatDraft,
  showChat,
  showEarlier,
  shownChat,
  showsChat,
  startChatViews,
  stopChatTurn,
  takeBackMessage,
  toggleChat,
  undoRewind,
  useChatViews,
  waitingMessages,
  watchTerminal,
} = await import('./chat-view-store')

const ID = 'session-1'
const row = (text: string, role: ChatViewRow['role'] = 'user'): ChatViewRow => ({
  id: text,
  role,
  text,
})
const rows = (...given: ChatViewRow[]): ChatViewEvent => ({
  type: 'rows',
  rows: given,
  reset: false,
  earlier: false,
})
const available = (is: boolean): ChatViewEvent => ({
  type: 'available',
  tool: is ? 'claude' : null,
})
/** How what came of a call starts that the user said no to with words of theirs. */
const REJECTED =
  "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:"
const view = () => useChatViews.getState().views[ID]!
const draft = () => useChatViews.getState().drafts[ID]
/** What the user is writing under the plan they are asked about. */
const under = () => useChatViews.getState().drafts[planDraft(ID)]
const shows = () => showsChat(useChatViews.getState(), ID)
const sending = () => view().sending.map(({ text }) => text)
/** Where the user took the chat back to. */
const rewind = () => useChatViews.getState().rewinds[ID]
/** The chat as it shows. */
const shown = () => shownChat(view(), rewind())
/** What the conversation says as it shows. */
const shownTexts = () => shown().content.rows!.map(({ text }) => text)
/** Lets what was begun with the agent's input box come to its end. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
/** Lets an agent that was stopped come to rest. */
const rested = () => new Promise((resolve) => setTimeout(resolve, 450))

/** What there is of the chats without any. */
const NONE = { views: {}, recalled: {}, shown: [], terminals: [], drafts: {}, rewinds: {} }

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(box, { text: '', takes: true, sends: 'sent', unread: '', goesBack: true })
  box.stops = () => {}
  listed = Promise.resolve({})
  useChatViews.setState(NONE)
  startChatViews()
})

/** The session, as one that can be shown as a chat, and is. */
async function shownAsChat(): Promise<void> {
  await settled()
  tell(ID, [available(true)])
  showChat(ID, true)
  await settled()
}

it('takes from what was kept what it can tell', () => {
  const a = { id: 'First', text: 'Look', draft: 'Look', last: 'Second' }
  const some = {
    shown: ['a', 3],
    terminals: [null, 'b'],
    drafts: { a: 'half', b: null },
    rewinds: { a, b: { id: 'First' }, c: null, d: 'e' },
  }
  expect(keptChats(some)).toEqual({
    shown: ['a'],
    terminals: ['b'],
    drafts: { a: 'half' },
    rewinds: { a },
  })
  const wrong = { shown: 'a', terminals: 'b', drafts: 'c', rewinds: 'd' }
  for (const kept of [null, 'x', 3, [], wrong]) {
    expect(keptChats(kept)).toEqual({ shown: [], terminals: [], drafts: {}, rewinds: {} })
  }
})

describe('the chats there are', () => {
  it('are those listed as the window starts, with what was told since', async () => {
    const state: ChatViewState = {
      tool: 'codex',
      status: 'busy',
      since: 1_000,
      waitingFor: null,
      turn: 't1',
      asks: [],
    }
    listed = Promise.resolve({ [ID]: state })
    startChatViews()
    tell(ID, [{ type: 'state', status: 'idle', since: 2_000, waitingFor: null, turn: null }])
    expect(useChatViews.getState().views).toEqual({})
    await settled()
    expect(view()).toMatchObject({
      tool: 'codex',
      content: { status: 'idle', since: 2_000, turn: null },
    })
  })

  it('show as chats again whose agents connect only now, where the user picked that', async () => {
    useChatViews.setState({ shown: [ID] })
    await settled()
    expect(shows()).toBe(false)
    tell(ID, [available(true)])
    expect(shows()).toBe(true)
    expect(api.openChatView).toHaveBeenCalledExactlyOnceWith(ID, 400)
  })

  it('are only switched to where there is one', async () => {
    await settled()
    toggleChat(ID)
    expect(shows()).toBe(false)
    tell(ID, [available(true)])
    toggleChat(ID)
    expect(shows()).toBe(true)
    toggleChat(ID)
    expect(shows()).toBe(false)
    expect(api.closeChatView).toHaveBeenCalledExactlyOnceWith(ID)
  })

  it('leave nothing behind once their session is gone', async () => {
    await shownAsChat()
    setChatDraft(ID, 'half')
    forgetChat(ID)
    expect(useChatViews.getState()).toEqual(NONE)
  })

  it('show first for an agent without a terminal of its own, until the user picks that', async () => {
    await settled()
    tell(ID, [{ type: 'available', tool: 'deepseek' }])
    expect(shows()).toBe(true)
    expect(api.openChatView).toHaveBeenCalledExactlyOnceWith(ID, 400)
    toggleChat(ID)
    expect(shows()).toBe(false)
    // As its agent connects again, with Hoot started anew.
    tell(ID, [{ type: 'available', tool: null }])
    tell(ID, [{ type: 'available', tool: 'deepseek' }])
    expect(shows()).toBe(false)
    toggleChat(ID)
    expect(shows()).toBe(true)
    forgetChat(ID)
    expect(useChatViews.getState()).toEqual(NONE)
  })

  it('are awaited for such an agent from its start on, until it connects', async () => {
    const session = { id: ID, toolId: 'deepseek', status: 'starting' } as const
    const awaits = (of: Parameters<typeof awaitsChat>[1] = session) =>
      awaitsChat(useChatViews.getState(), of)
    await settled()
    expect(awaits()).toBe(true)
    expect(awaits({ ...session, toolId: 'antigravity' })).toBe(true)
    expect(awaits({ ...session, status: 'exited' })).toBe(false)
    expect(awaits({ ...session, toolId: 'claude' })).toBe(false)
    expect(awaits({ ...session, toolId: 'shell' })).toBe(false)
    tell(ID, [{ type: 'available', tool: 'deepseek' }])
    expect(awaits()).toBe(false)
    // Its terminal is in sight as it ends, and where the user picked that.
    tell(ID, [{ type: 'available', tool: null }])
    expect(awaits()).toBe(false)
    forgetChat(ID)
    useChatViews.setState({ terminals: [ID] })
    expect(awaits()).toBe(false)
  })

  it('show more from further back, up to a limit', async () => {
    await shownAsChat()
    tell(ID, [{ type: 'rows', rows: [row('a')], reset: true, earlier: true }])
    expect(hasEarlier(view())).toBe(true)
    showEarlier(ID)
    expect(api.openChatView).toHaveBeenLastCalledWith(ID, 800)
    for (let more = 0; more < 20; more += 1) showEarlier(ID)
    expect(api.openChatView).toHaveBeenLastCalledWith(ID, 4_000)
    expect(hasEarlier(view())).toBe(false)
  })
})

const notice = (text: string, detail = ''): ChatViewNotice => ({ level: 'warning', text, detail })
/** Has the agent's terminal show these as what it warned of in the conversation since the user's last message. */
const said = (...notices: ChatViewNotice[]) => warnInTerminal({ began: [], now: [], said: notices })
/** The conversation told anew. */
const anew = (...given: ChatViewRow[]) => ({
  type: 'rows' as const,
  rows: given,
  reset: true,
  earlier: false,
})
const texts = () => view().content.rows?.map(({ text }) => text)

describe('what the agent warns of', () => {
  beforeEach(async () => {
    await settled()
    tell(ID, [available(true)])
    watchTerminal(ID, {} as Terminal)
  })

  it('is followed in its terminal for as long as the session can be shown as a chat', () => {
    expect(watch.follow.mock.calls).toEqual([['claude']])
    tell(ID, [available(false)])
    tell(ID, [available(true)])
    expect(watch.follow.mock.calls.slice(1)).toEqual([[null], ['claude']])
    warnInTerminal({ began: [notice('Unknown model')], now: [notice('Low')], said: null })
    expect(view().content).toMatchObject({
      began: [notice('Unknown model')],
      now: [notice('Low')],
      rows: null,
    })
    forgetChat(ID)
    expect(watch.stop).toHaveBeenCalledOnce()
  })

  it('shows in the turn it came in, once', () => {
    tell(ID, [anew(row('One'), row('Yes.', 'assistant'))])
    said(notice('Hook failed'))
    said(notice('Hook failed'), notice('Slow network'))
    expect(texts()).toEqual(['One', 'Yes.', 'Hook failed', 'Slow network'])
    tell(ID, [rows(row('Two'))])
    said()
    said(notice('Hook failed'))
    expect(texts()?.slice(4)).toEqual(['Two', 'Hook failed'])
    expect(view().content.rows?.at(-1)).toMatchObject({ role: 'notice', level: 'warning' })
  })

  it('shows once the conversation came, and not where that says it', () => {
    said(notice('API Error:\n  Overloaded'), notice('Session failed', '\nNo money left.'))
    expect(view().content.rows).toBeNull()
    const failed: ChatViewRow = { id: 'f', role: 'notice', level: 'error', text: 'No money left.' }
    tell(ID, [anew(row('One'), row('API Error: Overloaded', 'assistant'), failed)])
    expect(texts()).toEqual(['One', 'API Error: Overloaded', 'No money left.'])
    // Of an earlier turn, it does not say it of this one.
    tell(ID, [rows(row('Two'))])
    said(notice('API Error: Overloaded'))
    expect(texts()?.slice(3)).toEqual(['Two', 'API Error: Overloaded'])
  })

  it('stays where it came as the conversation is told anew, not in another one', () => {
    const warned = (id: string): ChatViewEvent => ({
      type: 'warned',
      row: { id, role: 'notice', ...notice(id) },
    })
    tell(ID, [anew(), warned('At first'), rows(row('One')), warned('First')])
    said(notice('Second'))
    expect(texts()).toEqual(['At first', 'One', 'First', 'Second'])
    tell(ID, [anew(row('One'), row('Yes.', 'assistant'), row('Two'))])
    expect(texts()).toEqual(['At first', 'One', 'First', 'Second', 'Yes.', 'Two'])
    // Only its end, which can start with any of them.
    tell(ID, [{ ...anew(row('One'), row('Two')), earlier: true }])
    expect(texts()).toEqual(['One', 'First', 'Second', 'Two'])
    tell(ID, [anew(row('Other'))])
    expect(texts()).toEqual(['Other'])
    tell(ID, [anew()])
    expect(texts()).toEqual([])
  })

  it('that comes while the terminal shows is there once the chat does', async () => {
    showChat(ID, true)
    tell(ID, [anew(row('One'))])
    said(notice('First'))
    showChat(ID, false)
    said(notice('Second'))
    said(notice('Third'))
    showChat(ID, true)
    tell(ID, [anew(row('One'), row('Two'), row('Three'))])
    expect(texts()).toEqual(['One', 'First', 'Two', 'Three', 'Third'])
    // What it said last is of a turn that is over by now.
    showChat(ID, false)
    showChat(ID, true)
    tell(ID, [anew(row('Three'), row('Four'))])
    expect(texts()).toEqual(['Three', 'Third', 'Four'])
    await settled()
  })
})

const does = (
  status: ChatViewStatus,
  since: number | null,
  turn: string | null = null,
): ChatViewEvent => ({ type: 'state', status, since, waitingFor: null, turn })
/** What the rows say, and those of where the agent was done how long it had worked. */
const ends = () => view().content.rows?.map(({ text, took }) => (took ? `${took}` : text))

describe('where the agent was done', () => {
  beforeEach(async () => {
    await settled()
    tell(ID, [available(true), anew(row('One'))])
  })

  it('says how long it worked, without how long the user took to answer', () => {
    tell(ID, [does('busy', 1_000), rows(row('Yes.', 'assistant')), does('idle', 4_000)])
    expect(ends()).toEqual(['One', 'Yes.', '3000'])
    tell(ID, [rows(row('Two')), does('busy', 10_000), does('waiting', 11_000)])
    tell(ID, [does('busy', 60_000), does('idle', 62_000)])
    expect(ends()).toEqual(['One', 'Yes.', '3000', 'Two', '3000'])
    expect(view().content.rows?.at(-1)).toMatchObject({ role: 'ended', took: 3_000 })
  })

  it('is there where the agent went on with another turn at once, without a word of that', () => {
    let count = 0
    const took = (...events: ChatViewEvent[]) => {
      tell(ID, [does('idle', 0), anew(row(`${(count += 1)}`)), ...events])
      tell(ID, [rows(row('Two'))])
      tell(ID, [does('idle', 9_000)])
      return view().content.rows?.flatMap(({ took: ms }) => ms ?? [])
    }
    const works = does('busy', 1_000, 't')
    // With a message that waited, and with what a subagent came back with, which was of no turn.
    const next = does('busy', 4_000, 'next')
    expect(took(works, next)).toEqual([3_000, 5_000])
    expect(took(works, does('busy', 4_000), next)).toEqual([3_000, 5_000])
    expect(took(works, does('busy', 1_000), does('busy', 4_000), next)).toEqual([3_000, 5_000])
    // Not as its turn only has a name, nor once the user had answered it.
    expect(took(does('busy', 1_000), works)).toEqual([8_000])
    expect(took(works, does('waiting', 3_000, 't'), does('busy', 4_000, 't'))).toEqual([7_000])
    expect(took(does('busy', 1_000), does('waiting', 3_000), does('busy', 4_000))).toEqual([7_000])
    expect(took(works, does('busy', 4_000, 't'))).toEqual([8_000])
  })

  it('comes before a message that waited for it, however they are told', () => {
    const stopped = row('[Request interrupted by user]')
    const [half, next] = [row('Half', 'assistant'), row('Two')]
    const goesOn = does('busy', 4_000, 'next')
    for (const events of [
      [[rows(half, stopped, next), does('idle', 4_000)], [goesOn]],
      [[rows(half, stopped, next), goesOn]],
      [[rows(half, stopped)], [rows(next), goesOn]],
      [
        [rows(half, stopped), does('idle', 4_000)],
        [rows(next), goesOn],
      ],
    ]) {
      tell(ID, [available(true), does('idle', 0), anew(row('One')), does('busy', 1_000, 't')])
      for (const told of events) tell(ID, told)
      expect(claudeItems(view().content.rows ?? [], true)).toMatchObject([
        { kind: 'message', text: 'One' },
        { kind: 'prose', text: 'Half' },
        { kind: 'stopped', took: 3_000 },
        { kind: 'message', text: 'Two' },
      ])
      expect(view().content).toMatchObject({ status: 'busy', since: 4_000, worked: 0 })
    }
    // One it read before it was done, of which it tells only then.
    const more = row('More', 'assistant')
    tell(ID, [available(true), does('idle', 0), anew(row('One')), does('busy', 1_000, 't')])
    tell(ID, [does('idle', 4_000)])
    tell(ID, [rows(half, next, more), rows(row('Stopped', 'stopped')), does('idle', 4_000)])
    expect(ends()).toEqual(['One', 'Half', 'Two', 'More', 'Stopped', '3000'])
    // One that got no answer.
    tell(ID, [available(true), does('idle', 0), anew(), does('busy', 1_000), rows(row('One'))])
    tell(ID, [does('idle', 4_000)])
    expect(ends()).toEqual(['One', '3000'])
  })

  it('comes after what is told of the turn only then, and before what follows', () => {
    watchTerminal(ID, {} as Terminal)
    tell(ID, [does('busy', 1_000), does('idle', 4_000), rows(row('Half', 'assistant'))])
    expect(ends()).toEqual(['One', 'Half', '3000'])
    said(notice('Slow network'))
    expect(ends()).toEqual(['One', 'Half', 'Slow network', '3000'])
    const failed: ChatViewRow = { ...row('Failed', 'notice'), level: 'error' }
    tell(ID, [rows(row('an answer', 'assistant'), failed, row('Two'))])
    const all = ['One', 'Half', 'Slow network', 'an answer', 'Failed', '3000', 'Two']
    expect(ends()).toEqual(all)
    // What another turn begins with can be told before that it does.
    tell(ID, [does('busy', 10_000), rows(row('Yes.', 'assistant')), does('idle', 12_000)])
    tell(ID, [rows(row('It is done', 'notice'))])
    expect(ends()).toEqual([...all, 'Yes.', '2000', 'It is done'])
    const kept = ['One', 'Half', 'an answer', 'Failed', 'Two', 'Yes.']
    tell(ID, [anew(...kept.map((text) => row(text)))])
    expect(ends()).toEqual([...all, 'Yes.', '2000'])
  })

  it('stays there as the conversation is told anew', () => {
    tell(ID, [does('busy', 1_000), rows(row('Yes.', 'assistant')), does('idle', 4_000)])
    tell(ID, [rows(row('Two'))])
    tell(ID, [anew(row('One'), row('Yes.', 'assistant'), row('Two'), row('Three'))])
    expect(ends()).toEqual(['One', 'Yes.', '3000', 'Two', 'Three'])
    // Claude Code keeps how long most turns took, by its own measure.
    const kept: ChatViewRow = { id: 'kept', role: 'ended', text: '', took: 3_001 }
    tell(ID, [anew(row('One'), row('Yes.', 'assistant'), kept, row('Two'))])
    expect(ends()).toEqual(['One', 'Yes.', '3001', 'Two'])
  })

  it('is not told of by itself, nor where it is not known, or not for long', () => {
    tell(ID, [does('busy', 1_000), does('idle', 1_900)])
    tell(ID, [does('busy', null), does('idle', 9_000)])
    // As it is listed once the window starts.
    tell(ID, [does('idle', 19_000)])
    expect(ends()).toEqual(['One'])
    tell(ID, [
      does('busy', 20_000),
      does('idle', 30_000),
      does('busy', 40_000),
      does('idle', 50_000),
    ])
    expect(ends()).toEqual(['One', '10000'])
    tell(ID, [anew(), does('busy', 60_000), does('idle', 70_000)])
    expect(ends()).toEqual([])
  })
})

describe('what the user is writing', () => {
  it('goes along from the terminal into the chat and back', async () => {
    box.text = 'half a thought'
    await shownAsChat()
    expect(draft()).toBe('half a thought')
    expect(box.text).toBe('')
    setChatDraft(ID, 'half a thought, and more')
    showChat(ID, false)
    await settled()
    expect(box.text).toBe('half a thought, and more')
    expect(draft()).toBeUndefined()
  })

  it('stays in the chat where the terminal takes no text', async () => {
    await shownAsChat()
    setChatDraft(ID, 'half')
    box.takes = false
    showChat(ID, false)
    await settled()
    expect(draft()).toBe('half')
  })

  it('is left in the terminal too where it names a picture pasted there, which goes with it', async () => {
    box.text = '[Image #1] look'
    await shownAsChat()
    expect([draft(), box.text]).toEqual(['[Image #1] look', '[Image #1] look'])
    // Taken out in the chat, it is out of the terminal as well.
    setChatDraft(ID, '')
    showChat(ID, false)
    await settled()
    expect(box.text).toBe('')
  })

  it('stays where it is as the user goes back at once', async () => {
    await shownAsChat()
    setChatDraft(ID, 'half')
    showChat(ID, false)
    showChat(ID, true)
    await settled()
    expect([draft(), box.text]).toEqual(['half', ''])
  })
})

describe('files', () => {
  it('go with the message: pictures as such, the path of any other where the caret is', async () => {
    await shownAsChat()
    setChatDraft(ID, 'Look')
    const pasted = new File(['png'], 'image.png', { type: 'image/png' })
    await addChatFiles(ID, [new File([], 'shot.png'), new File([], 'app.ts'), pasted])
    expect(draft()).toBe('Look @"/me/a shot.png" @/work/.hoot/tmp/media/pasted-1.png')
    expect(execCommand).toHaveBeenCalledExactlyOnceWith('insertText', false, '/me/app.ts ')
    expect(api.addChatViewPicture).toHaveBeenCalledExactlyOnceWith(
      ID,
      'image/png',
      new Uint8Array([112, 110, 103]),
    )
    // The same one again.
    await addChatFiles(ID, [new File([], 'shot.png')])
    expect(draft()).toBe('Look @"/me/a shot.png" @/work/.hoot/tmp/media/pasted-1.png')
  })

  it('that cannot be saved are said not to be added', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    api.addChatViewPicture.mockRejectedValueOnce(new Error('No space left.'))
    await shownAsChat()
    await addChatFiles(ID, [new File(['png'], 'image.png', { type: 'image/png' })])
    expect(draft()).toBeUndefined()
    expect(toast.error).toHaveBeenCalledOnce()
  })
})

describe('a message sent', () => {
  it('shows at once, until it is in the conversation', async () => {
    await shownAsChat()
    setChatDraft(ID, 'First\n')
    sendChatMessage(ID)
    setChatDraft(ID, 'Second')
    sendChatMessage(ID)
    expect(sending()).toEqual(['First', 'Second'])
    expect(draft()).toBeUndefined()
    await settled()
    expect(api.sendChatViewMessage.mock.calls).toEqual([
      [ID, 'First'],
      [ID, 'Second'],
    ])
    tell(ID, [rows(row('First'))])
    expect(sending()).toEqual(['Second'])
    // An answer is no message.
    tell(ID, [rows(row('Yes', 'assistant'))])
    expect(sending()).toEqual(['Second'])
    tell(ID, [{ type: 'queued', texts: ['Second'] }])
    expect(sending()).toEqual([])
  })

  it('is told from others on their way by its text', async () => {
    await shownAsChat()
    const send = (text: string) => {
      setChatDraft(ID, text)
      sendChatMessage(ID)
    }
    // No conversation has that as a message.
    send('/compact')
    send('Second')
    tell(ID, [{ type: 'queued', texts: ['Second'] }])
    expect(sending()).toEqual(['/compact'])
    // One that waited comes into the conversation.
    send('Third')
    tell(ID, [rows(row('Second')), { type: 'queued', texts: [] }])
    expect(sending()).toEqual(['/compact', 'Third'])
    // One that reads otherwise there is the first.
    tell(ID, [rows(row('Greet Ada.'))])
    expect(sending()).toEqual(['Third'])
  })

  it('waits where the agent is at something else already', async () => {
    await shownAsChat()
    const state = { type: 'state', since: null, waitingFor: null, turn: null } as const
    for (const status of ['idle', 'busy', 'waiting'] as const) {
      tell(ID, [{ ...state, status }])
      for (const text of ['First', 'Second']) {
        setChatDraft(ID, text)
        sendChatMessage(ID)
      }
      expect(view().sending.map(({ waits }) => waits)).toEqual([status !== 'idle', true])
      const sent = ['First', 'Second'].map((text) => ({ ...row(text), id: `${status} ${text}` }))
      tell(ID, [rows(...sent)])
    }
    await settled()
  })

  it('queues while a turn runs, and does not while the agent is idle', async () => {
    await shownAsChat()
    tell(ID, [{ type: 'state', since: null, waitingFor: null, turn: 't1', status: 'busy' }])
    setChatDraft(ID, 'Later')
    sendChatMessage(ID, ID, false, 'queue')
    expect(view().sending).toMatchObject([{ text: 'Later', waits: true }])
    await settled()
    expect(api.sendChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Later', 'queue')
    tell(ID, [{ type: 'queued', texts: ['Later'] }])

    tell(ID, [{ type: 'state', since: null, waitingFor: null, turn: null, status: 'idle' }])
    api.sendChatViewMessage.mockClear()
    setChatDraft(ID, 'Now')
    sendChatMessage(ID)
    expect(view().sending).toMatchObject([{ text: 'Now', waits: false }])
    await settled()
    expect(api.sendChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Now')
  })

  it('is not queued where it answers what the agent asks', async () => {
    await shownAsChat()
    tell(ID, [
      { type: 'state', since: null, waitingFor: null, turn: 't1', status: 'waiting' },
      {
        type: 'asks',
        asks: [
          { id: 1, tool: 'ExitPlanMode', input: { plan: '# Plan' }, agent: null, suggestions: [] },
        ],
      },
    ])
    setChatDraft(ID, 'Smaller steps')
    sendChatMessage(ID)
    expect(view().sending).toMatchObject([{ text: 'Smaller steps', waits: false }])
    await settled()
  })

  it('is read at once where it is what to change in a plan, with which it comes into the conversation', async () => {
    await shownAsChat()
    const input = { plan: '# Plan' }
    const state = { type: 'state', since: null, waitingFor: null, turn: 't1' } as const
    tell(ID, [
      { ...state, status: 'waiting' },
      rows({ ...row('', 'assistant'), id: 'a', uses: [{ id: 'p', name: 'ExitPlanMode', input }] }),
      {
        type: 'asks',
        asks: [{ id: 1, tool: 'ExitPlanMode', input, agent: null, suggestions: [] }],
      },
    ])
    setChatDraft(ID, 'Smaller steps')
    sendChatMessage(ID)
    expect(view().sending).toMatchObject([{ text: 'Smaller steps', waits: false }])
    const text = `${REJECTED}\nSmaller steps`
    tell(ID, [rows({ ...row(''), id: 'r', results: [{ id: 'p', text, isError: true }] })])
    expect(sending()).toEqual([])
    await settled()
  })

  it('is not one of spaces alone', async () => {
    await shownAsChat()
    setChatDraft(ID, ' \n')
    sendChatMessage(ID)
    await settled()
    expect(api.sendChatViewMessage).not.toHaveBeenCalled()
  })

  it('goes back where it was written if the agent does not take it, before what was written since', async () => {
    await shownAsChat()
    for (const result of ['refused', 'unsent'] as const) {
      box.sends = result
      setChatDraft(ID, 'First')
      sendChatMessage(ID)
      setChatDraft(ID, 'Second')
      await settled()
      expect(sending()).toEqual([])
      expect(draft()).toBe('First\nSecond')
    }
    expect(toast.error).toHaveBeenCalledTimes(2)
    // Its pictures stay after all of the text.
    setChatDraft(ID, 'First @/me/a.png')
    sendChatMessage(ID)
    setChatDraft(ID, 'Second @/me/b.png')
    await settled()
    expect(draft()).toBe('First\nSecond @/me/a.png @/me/b.png')
  })
})

describe('a message on its way', () => {
  const state = { type: 'state', since: null, waitingFor: null, turn: 't1' } as const

  it('stays so while the conversation is told anew, until that has it', async () => {
    await shownAsChat()
    tell(ID, [rows(row('First'), row('Yes', 'assistant'))])
    setChatDraft(ID, 'Second')
    sendChatMessage(ID)
    tell(ID, [anew(row('First'), row('Yes', 'assistant'))])
    expect(sending()).toEqual(['Second'])
    tell(ID, [anew(row('First'), row('Yes', 'assistant'), row('Second'))])
    expect(sending()).toEqual([])
    await settled()
  })

  it('is none of those there were before the conversation is told first', async () => {
    await shownAsChat()
    setChatDraft(ID, 'Second')
    sendChatMessage(ID)
    tell(ID, [anew(row('First'), row('Yes', 'assistant'))])
    expect(sending()).toEqual(['Second'])
    await settled()
  })

  it('is gone once the agent is at what it asks, where that is to write down what came before', async () => {
    await shownAsChat()
    tell(ID, [rows(row('First'))])
    for (const text of ['/compact in short', 'Second']) {
      setChatDraft(ID, text)
      sendChatMessage(ID)
    }
    tell(ID, [{ ...state, status: 'busy', compacting: true }])
    expect(sending()).toEqual(['Second'])
    await settled()
  })
})

describe('a chat the user takes back', () => {
  const PICTURE = '@"/me/a shot.png"'
  const before = [row('First'), row('Yes', 'assistant'), row('Second'), row('No', 'assistant')]
  const state = { type: 'state', since: null, waitingFor: null, turn: 't1' } as const
  const idle = { ...state, status: 'idle', turn: null } as const
  const ask = { id: 1, tool: 'Bash', input: {}, agent: null, suggestions: [] }
  /** The session, taken back to before a message, which is that of `id` unless it says more. */
  async function takenBack(id = 'Second', text = id): Promise<void> {
    await shownAsChat()
    tell(ID, [rows(...before)])
    rewindChat(ID, { id, text })
  }

  /** The same, while its agent is at something. */
  async function takenBackAtWork(): Promise<void> {
    await shownAsChat()
    tell(ID, [
      rows(...before),
      { ...state, status: 'waiting' },
      { type: 'asks', asks: [ask] },
      { type: 'queued', texts: ['Later'] },
    ])
    rewindChat(ID, { id: 'Second', text: 'Second' })
  }

  it('has the message in the message box, and none of what came after it', async () => {
    await takenBack()
    expect([shownTexts(), draft()]).toEqual([['First', 'Yes'], 'Second'])
    await rested()
    // The agent has yet to go back.
    expect(api.stopChatView).not.toHaveBeenCalled()
    expect(api.rewindChatView).not.toHaveBeenCalled()
    expect(view().content.rows).toHaveLength(4)
  })

  it('tells whether they wrote anything since', async () => {
    await shownAsChat()
    tell(ID, [rows(...before)])
    setChatDraft(ID, 'Half')
    expect(isAsRewound(ID)).toBe(false)
    rewindChat(ID, { id: 'Second', text: 'Second' })
    expect(isAsRewound(ID)).toBe(true)
    setChatDraft(ID, 'Second\n\nHalf one')
    expect(isAsRewound(ID)).toBe(false)
    // As once what they typed is taken back.
    setChatDraft(ID, 'Second\n\nHalf')
    expect(isAsRewound(ID)).toBe(true)
    undoRewind(ID)
    expect([isAsRewound(ID), draft()]).toEqual([false, 'Half'])
  })

  it('has all of it again where they undo that', async () => {
    await takenBack()
    undoRewind(ID)
    expect(shown()).toBe(view())
    expect([rewind(), draft()]).toEqual([undefined, undefined])
    expect(api.rewindChatView).not.toHaveBeenCalled()
  })

  it('leaves what they were writing below it, and that alone once it is undone', async () => {
    await shownAsChat()
    tell(ID, [rows(...before)])
    setChatDraft(ID, 'Half @"/me/b.png"')
    rewindChat(ID, { id: 'Second', text: `Second ${PICTURE}` })
    expect(draft()).toBe(`Second\n\nHalf ${PICTURE} @/me/b.png`)
    undoRewind(ID)
    expect(draft()).toBe('Half @/me/b.png')
    // Pictures alone.
    rewindChat(ID, { id: 'Second', text: PICTURE })
    expect(draft()).toBe(`Half ${PICTURE} @/me/b.png`)
    undoRewind(ID)
    expect(draft()).toBe('Half @/me/b.png')
  })

  it('leaves the message where they changed it, as it is undone', async () => {
    await takenBack()
    setChatDraft(ID, 'Second one')
    undoRewind(ID)
    expect([shownTexts(), draft()]).toEqual([['First', 'Yes', 'Second', 'No'], 'Second one'])
  })

  it('goes back further with another message in place of the one before', async () => {
    await takenBack()
    rewindChat(ID, { id: 'First', text: 'First' })
    expect([shownTexts(), draft()]).toEqual([[], 'First'])
    undoRewind(ID)
    expect([shownTexts(), draft()]).toEqual([['First', 'Yes', 'Second', 'No'], undefined])
  })

  it('goes on from there with the next message, once the agent went back', async () => {
    await takenBack()
    setChatDraft(ID, 'Third')
    sendChatMessage(ID)
    expect(rewind()).toBeUndefined()
    expect(shown().sending).toMatchObject([{ text: 'Third', waits: false }])
    expect(shownTexts()).toEqual(['First', 'Yes'])
    await settled()
    expect(api.rewindChatView).toHaveBeenCalledExactlyOnceWith(ID, 'Second')
    expect(api.sendChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Third')
    // What came yet before it did.
    tell(ID, [rows(row('Later')), idle])
    expect([sending(), shownTexts()]).toEqual([['Third'], ['First', 'Yes']])
    tell(ID, [anew(row('First'), row('Yes', 'assistant'))])
    expect([sending(), shownTexts()]).toEqual([['Third'], ['First', 'Yes']])
    expect(shown()).toBe(view())
    tell(ID, [rows(row('Third'))])
    expect([sending(), shownTexts()]).toEqual([[], ['First', 'Yes', 'Third']])
  })

  it('has the message also where that is told with the conversation at once', async () => {
    await takenBack()
    setChatDraft(ID, 'Third')
    sendChatMessage(ID)
    tell(ID, [anew(row('First'), row('Yes', 'assistant'), row('Third'))])
    expect([sending(), shownTexts()]).toEqual([[], ['First', 'Yes', 'Third']])
    await settled()
  })

  it('is as before the message was sent where the agent cannot go back', async () => {
    box.goesBack = false
    await takenBack()
    setChatDraft(ID, 'Third\n')
    sendChatMessage(ID)
    await settled()
    expect(api.sendChatViewMessage).not.toHaveBeenCalled()
    expect([sending(), shownTexts(), draft()]).toEqual([[], ['First', 'Yes'], 'Third'])
    expect(toast.error).toHaveBeenCalledOnce()
    undoRewind(ID)
    expect(shown()).toBe(view())
  })

  it('stays gone back where the agent does not take the message then', async () => {
    box.sends = 'refused'
    await takenBack()
    setChatDraft(ID, 'Third')
    sendChatMessage(ID)
    await settled()
    expect([rewind(), sending(), draft()]).toEqual([undefined, [], 'Third'])
    expect(toast.error).toHaveBeenCalledOnce()
  })

  it('has its agent stop at what goes, and at what waited for that', async () => {
    box.stops = () => {
      tell(ID, [idle])
      box.stops = () => tell(ID, [idle])
      tell(ID, [{ ...state, status: 'busy', turn: 't2' }, rows(row('Later'))])
    }
    await takenBackAtWork()
    expect(shown()).toMatchObject({ content: { status: 'idle', asks: [], queued: [] } })
    await rested()
    expect(api.stopChatView).toHaveBeenCalledTimes(2)
    expect([shownTexts(), draft()]).toEqual([['First', 'Yes'], 'Second'])
    expect(toast.info).not.toHaveBeenCalled()
    undoRewind(ID)
    expect(shownTexts()).toEqual(['First', 'Yes', 'Second', 'No', 'Later'])
  })

  it('has what its agent gives back unread below the message, and that alone once it is undone', async () => {
    box.unread = 'Later'
    box.stops = () => tell(ID, [idle])
    setChatDraft(ID, 'Half')
    await takenBackAtWork()
    await rested()
    expect([draft(), isAsRewound(ID)]).toEqual(['Second\n\nLater\n\nHalf', true])
    undoRewind(ID)
    expect(draft()).toBe('Later\n\nHalf')
  })

  it('has its agent stop at what it begins by itself later', async () => {
    box.stops = () => tell(ID, [idle])
    await takenBack()
    tell(ID, [{ ...state, status: 'busy' }])
    // It is not known what the agent is at before that.
    expect(api.stopChatView).not.toHaveBeenCalled()
    tell(ID, [rows(row('It is done.', 'assistant'))])
    await rested()
    expect(api.stopChatView).toHaveBeenCalledOnce()
    expect(shownTexts()).toEqual(['First', 'Yes'])
  })

  it('goes on as it was with another message from elsewhere, which a toast says', async () => {
    await takenBack()
    tell(ID, [{ ...state, status: 'busy' }, rows(row('On the phone'), row('Hi', 'assistant'))])
    expect(shown()).toBe(view())
    expect(draft()).toBe('Second')
    expect(toast.info).toHaveBeenCalledOnce()
    await rested()
    expect(api.stopChatView).not.toHaveBeenCalled()
  })

  it('is no more where the conversation is another', async () => {
    await takenBack()
    tell(ID, [anew(row('Elsewhere'))])
    expect(rewind()).toBeUndefined()
    expect(shownTexts()).toEqual(['Elsewhere'])
  })

  it('is still that with Hoot started anew', async () => {
    await takenBack()
    tell(ID, [available(false)])
    expect(rewind()).toMatchObject({ id: 'Second', text: 'Second', last: 'Second' })
    tell(ID, [available(true), anew(...before)])
    expect([shownTexts(), draft()]).toEqual([['First', 'Yes'], 'Second'])
  })

  it('has the agent go back as its terminal shows, which gets the message', async () => {
    await takenBack()
    showChat(ID, false)
    await settled()
    expect(api.rewindChatView).toHaveBeenCalledExactlyOnceWith(ID, 'Second')
    expect([rewind(), box.text, draft()]).toEqual([undefined, 'Second', undefined])
  })

  it('leaves nothing behind once its session is gone', async () => {
    await takenBack()
    forgetChat(ID)
    expect(useChatViews.getState()).toEqual(NONE)
  })
})

/** Has these wait for the agent, of which the last `retractable` can be taken back. */
const waitFor = (items: string[], retractable = items.length) =>
  tell(ID, [{ type: 'queued', texts: items, retractable }])
const waitingTexts = () => waitingMessages(view()).map(({ text }) => text)
const retractReturns = (isBack: boolean, rest = '') =>
  api.retractChatViewMessage.mockResolvedValueOnce({ isBack, rest })

describe('a message that waits', () => {
  it('is told with whether it can be taken back, which one on its way cannot', async () => {
    await shownAsChat()
    tell(ID, [{ type: 'state', since: null, waitingFor: null, turn: 't1', status: 'busy' }])
    waitFor(['First', 'Second'], 1)
    setChatDraft(ID, 'Third')
    sendChatMessage(ID)
    expect(waitingMessages(view())).toEqual([
      { text: 'First', canGo: false },
      { text: 'Second', canGo: true },
      { text: 'Third', canGo: false },
    ])
    await settled()
  })

  it('goes at once as the user takes it back, the last of those that say the same', async () => {
    await shownAsChat()
    waitFor(['Same', 'Other', 'Same'])
    setChatDraft(ID, 'Half')
    takeBackMessage(ID, 'Same')
    expect([waitingTexts(), draft()]).toEqual([['Same', 'Other'], 'Half'])
    takeBackMessage(ID, 'Same')
    expect(waitingTexts()).toEqual(['Other'])
    // Until the agent has told that they are gone.
    waitFor(['Same', 'Other'])
    expect(waitingTexts()).toEqual(['Other'])
    api.retractChatViewMessage.mockImplementationOnce(async () => {
      waitFor(['Same', 'Other'])
      return { isBack: true, rest: '' }
    })
    await settled()
    expect(api.retractChatViewMessage.mock.calls).toEqual([
      [ID, 'Same'],
      [ID, 'Same'],
    ])
    waitFor(['Other'])
    expect([waitingTexts(), view().retracted, draft()]).toEqual([['Other'], [], 'Half'])
  })

  it('goes to the message box where the user edits it, above what is there', async () => {
    await shownAsChat()
    waitFor(['First', 'Second'])
    setChatDraft(ID, 'Half')
    retractReturns(true)
    takeBackMessage(ID, 'First', true)
    expect([waitingTexts(), draft()]).toEqual([['Second'], 'First\n\nHalf'])
    await settled()
    expect(draft()).toBe('First\n\nHalf')
  })

  it('is there again where the agent read it by then, and no longer in the message box', async () => {
    await shownAsChat()
    waitFor(['First'])
    setChatDraft(ID, 'Half')
    for (const comes of [
      async () => ({ isBack: false, rest: '' }),
      () => Promise.reject(Error()),
    ]) {
      api.retractChatViewMessage.mockImplementationOnce(comes)
      takeBackMessage(ID, 'First', true)
      expect([waitingTexts(), draft()]).toEqual([[], 'First\n\nHalf'])
      await settled()
      expect([waitingTexts(), draft()]).toEqual([['First'], 'Half'])
    }
  })

  it('has the others the agent did not take again go to the message box', async () => {
    await shownAsChat()
    waitFor(['First', 'Second'])
    setChatDraft(ID, 'Half')
    retractReturns(true, 'Second')
    takeBackMessage(ID, 'First')
    await settled()
    expect(draft()).toBe('Second\n\nHalf')
  })

  it('goes into the turn that is running when it is sent now', async () => {
    await shownAsChat()
    tell(ID, [{ type: 'state', since: null, waitingFor: null, turn: 't1', status: 'busy' }])
    waitFor(['First', 'Second', 'Third'])
    sendWaitingNow(ID, 'Second')
    expect(waitingTexts()).toEqual(['First', 'Third'])
    await settled()
    expect(api.steerChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Second')
    expect(waitingTexts()).toEqual(['First', 'Third'])
    waitFor(['First', 'Third'])
    await vi.waitFor(() => expect(waitingTexts()).toEqual(['First', 'Third']))
    // The retraction comes off once the host has taken the message off the queue, and with it the box's work ends.
    await vi.waitFor(() => expect(view().retracted).toEqual([]))
  })

  it('comes back on the cards where the host leaves it queued', async () => {
    await shownAsChat()
    tell(ID, [{ type: 'state', since: null, waitingFor: null, turn: 't1', status: 'busy' }])
    waitFor(['First', 'Second'])
    api.steerChatViewMessage.mockResolvedValueOnce('queued')
    sendWaitingNow(ID, 'First')
    expect(waitingTexts()).toEqual(['Second'])
    await settled()
    expect(waitingTexts()).toEqual(['First', 'Second'])
    expect(toast.error).toHaveBeenCalled()
  })
})

describe('a plan the user is asked about', () => {
  const input = { plan: '# Plan' }
  const ask = { id: 1, tool: 'ExitPlanMode', input, agent: null, suggestions: [] }

  /** The session, whose agent asks about its plan, with what the user writes under that. */
  async function asked(words: string): Promise<void> {
    await shownAsChat()
    tell(ID, [
      { type: 'state', since: null, waitingFor: null, turn: 't1', status: 'waiting' },
      { type: 'asks', asks: [ask] },
    ])
    setChatDraft(planDraft(ID), words)
  }

  it('says what they edited in it at once', async () => {
    await asked('')
    editPlan(ID, 1, '# Another')
    expect(api.editChatViewPlan).toHaveBeenCalledExactlyOnceWith(ID, 1, '# Another')
    expect(view().content.asks).toEqual([{ ...ask, edited: '# Another' }])
  })

  it('takes what is written under it by itself, apart from what is in the message box', async () => {
    await asked('Smaller steps')
    setChatDraft(ID, 'Later')
    sendChatMessage(ID, planDraft(ID))
    expect([under(), draft()]).toEqual([undefined, 'Later'])
    expect(view().sending).toMatchObject([{ text: 'Smaller steps', waits: false }])
    await settled()
    expect(api.sendChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Smaller steps')
  })

  it('goes on with what is said as it is approved, which waits to be read', async () => {
    await asked('Start with the button')
    sendChatMessage(ID, planDraft(ID), true)
    expect(view().sending).toMatchObject([{ text: 'Start with the button', waits: true }])
    await settled()
  })

  it('leaves what is written under it in the message box, where it was answered elsewhere', async () => {
    await asked('Smaller')
    setChatDraft(ID, 'Later')
    tell(ID, [{ type: 'asks', asks: [ask] }])
    expect(under()).toBe('Smaller')
    tell(ID, [{ type: 'asks', asks: [] }])
    expect([under(), draft()]).toEqual([undefined, 'Smaller\nLater'])
  })

  it('leaves nothing behind once its session is gone', async () => {
    await asked('Smaller')
    forgetChat(ID)
    expect(useChatViews.getState().drafts).toEqual({})
  })
})

/** The agent of the session is done with all it asked. */
const isAnswered = () => tell(ID, [{ type: 'asks', asks: [] }])
/** What the user answered, as the conversation has it. */
const given = () => view().content.rows!.flatMap(({ asked }) => asked?.answers ?? [])

describe('questions the user answers', () => {
  const question = { id: 'q', header: 'Color', question: 'Which?', options: [{ label: 'Red' }] }
  const ANSWERS = { 'Which?': 'Red' }

  /** The session, whose agent, that of `tool`, asks one in its first turn. */
  async function asked(tool: ChatViewTool, asks: object = question): Promise<void> {
    await settled()
    tell(ID, [{ type: 'available', tool }])
    const input = { questions: [asks] }
    const ask = { id: 1, tool: 'questions', input, agent: null, suggestions: [] }
    tell(ID, [anew(row('Go')), { type: 'asks', asks: [ask] }])
  }

  it('stay with their answers in the conversation of an agent that keeps none', async () => {
    await asked('codex')
    answerChat(ID, 1, { allow: true, answers: ANSWERS })
    expect(api.answerChatView).toHaveBeenCalledExactlyOnceWith(ID, 1, {
      allow: true,
      answers: ANSWERS,
    })
    expect(given()).toEqual([])
    isAnswered()
    expect(given()).toEqual(['Red'])
    // Also as that is told anew.
    tell(ID, [anew(row('Go'), row('Red it is.', 'assistant'))])
    expect(texts()).toEqual(['Go', '', 'Red it is.'])
  })

  it('stay without an answer where the user puts them away, or writes something else', async () => {
    await asked('codex')
    answerChat(ID, 1, { allow: false })
    isAnswered()
    expect(given()).toEqual([''])
    await asked('codex')
    setChatDraft(ID, 'Neither')
    sendChatMessage(ID)
    isAnswered()
    expect(given()).toEqual([''])
    await settled()
  })

  it('leave nothing more where the agent keeps them, or they are no part of what is said', async () => {
    await asked('claude')
    const use = { id: 'c', name: 'AskUserQuestion', input: { questions: [question] } }
    tell(ID, [rows({ ...row('', 'assistant'), uses: [use] })])
    answerChat(ID, 1, { allow: true, answers: ANSWERS })
    isAnswered()
    expect(given()).toEqual([])
    // As which model the session is to have.
    await asked('deepseek', { ...question, current: 'Red' })
    answerChat(ID, 1, { allow: true, answers: ANSWERS })
    isAnswered()
    expect(given()).toEqual([])
  })

  it('leave nothing where they were answered in the terminal', async () => {
    await asked('codex')
    isAnswered()
    expect(given()).toEqual([])
  })
})

describe('stopping', () => {
  it('puts what the agent gives back unread before what the user is writing', async () => {
    await shownAsChat()
    setChatDraft(ID, 'Third')
    await stopChatTurn(ID)
    expect(draft()).toBe('Third')
    box.unread = 'First\n\nSecond @/me/a.png'
    await stopChatTurn(ID)
    expect(draft()).toBe('First\n\nSecond\n\nThird @/me/a.png')
  })
})

describe('settings, context and starting from the new-session box', () => {
  it('restores settings and context from listChatViews and preserves them in shownChat', async () => {
    const settings = {
      model: { provider: null, id: 'claude-opus-4-6' },
      effort: 'high',
      mode: 'plan',
      modes: ['default', 'plan', 'auto'],
    }
    const context = { percent: 42, tokens: 84_000, window: 200_000 }
    listed = Promise.resolve({
      [ID]: {
        tool: 'claude',
        status: 'idle',
        since: null,
        waitingFor: null,
        turn: null,
        asks: [],
        settings,
        context,
      },
    })
    startChatViews()
    await settled()
    expect(view().content.settings).toEqual(settings)
    expect(view().content.context).toEqual(context)
    expect(shown().content.settings).toEqual(settings)
    expect(shown().content.context).toEqual(context)
  })

  it('seeds a starting chat with the first message and closes its rail when available arrives', async () => {
    vi.useFakeTimers()
    try {
      seedStartingChat(ID, 'claude', 'Build the feature', 12345)
      expect(shows()).toBe(true)
      expect(sending()).toEqual(['Build the feature'])
      expect(view().railClosingAt).toBe(12345)

      tell(ID, [available(true)])
      expect(view().tool).toBe('claude')
      expect(sending()).toEqual(['Build the feature'])
      expect(view().railClosingAt).toBe(12345)
      // Once available arrived, the 3s fallback timer must not switch to terminal.
      vi.advanceTimersByTime(4_000)
      expect(shows()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to the terminal if a seeded starting chat never becomes available', () => {
    vi.useFakeTimers()
    try {
      seedStartingChat(ID, 'claude', 'Hello', 5000)
      expect(shows()).toBe(true)
      vi.advanceTimersByTime(3_100)
      expect(shows()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

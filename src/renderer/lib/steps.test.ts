import { describe, expect, it } from 'vitest'
import {
  EMPTY_CHAT_VIEW,
  type ChatViewContent,
  type ChatViewItem,
  type Thought,
  type ToolCall,
} from '../../shared/chat-view'
import { en } from '../../shared/i18n/en'
import {
  currentCall,
  deedsOf,
  doingOf,
  endsInWords,
  purposeOf,
  purposesOf,
  thoughtTitle,
  withSteps,
  type ShownItem,
  type Step,
} from './steps'

let made = 0

const call = (name: string, subject = '', more: Partial<ToolCall> = {}): ToolCall => ({
  id: `c${(made += 1)}`,
  name,
  subject,
  file: null,
  lines: null,
  status: 'done',
  parts: [],
  ...more,
})
const ofFile = (name: string, path: string, more: Partial<ToolCall> = {}) =>
  call(name, path, { file: path, ...more })
const command = (text: string, more: Partial<ToolCall> = {}) =>
  call('Bash', text, { parts: [{ kind: 'command', text, language: 'sh' }], ...more })
/** A command that comes with what it is for. */
const commandFor = (purpose: string, more: Partial<ToolCall> = {}) =>
  call('Bash', 'npm test', {
    parts: [{ kind: 'command', text: 'npm test', language: 'sh', purpose }],
    ...more,
  })
const thought = (text: string, more: Partial<Thought> = {}): Thought => ({
  id: `t${(made += 1)}`,
  text,
  status: 'done',
  ...more,
})
const running = { status: 'running' } as const

const prose: ChatViewItem = { kind: 'prose', id: 'p', text: 'So.' }
const calls = (...of: ToolCall[]): ChatViewItem => ({ kind: 'calls', id: of[0]!.id, calls: of })
const thinks = (of: Thought): ChatViewItem => ({ kind: 'thought', ...of })
/** Each thing that shows by its kind, or, of steps / subagents, the ids. */
const shape = (items: readonly ShownItem[]) =>
  items.map((item) =>
    item.kind === 'steps'
      ? [item.id, item.steps.map(({ id }) => id)]
      : item.kind === 'subagents'
        ? ['subagents', item.calls.map(({ id }) => id)]
        : item.kind,
  )

describe('withSteps', () => {
  it('puts what an agent thought and called together until it writes something', () => {
    const [a, b, c] = [call('Read'), call('Read'), call('Read')]
    const [t, u] = [thought('Hm.'), thought('So.')]
    const items = [thinks(t), calls(a, b), thinks(u), prose, calls(c)]
    expect(shape(withSteps([], items))).toEqual([
      [t.id, [t.id, a.id, b.id, u.id]],
      'prose',
      [c.id, [c.id]],
    ])
  })

  it('goes on with the steps at the end of what shows, and leaves that as it was', () => {
    const [a, b] = [call('Read'), call('Read')]
    const before = withSteps([], [prose, calls(a)])
    expect(shape(withSteps(before, [calls(b)]))).toEqual(['prose', [a.id, [a.id, b.id]]])
    expect(shape(before)).toEqual(['prose', [a.id, [a.id]]])
    expect(shape(withSteps(before, []))).toEqual(shape(before))
  })

  it('splits subagent calls into their own groups while keeping adjacent tool calls in steps', () => {
    const [r, a1, a2, b] = [
      call('Read'),
      call('Agent', 'One'),
      call('Task', 'Two'),
      call('Bash', 'ls'),
    ]
    expect(shape(withSteps([], [calls(r, a1, a2, b)]))).toEqual([
      [r.id, [r.id]],
      ['subagents', [a1.id, a2.id]],
      [b.id, [b.id]],
    ])
  })
})

const title = (text: string) => thoughtTitle(thought(text))

describe('purposeOf', () => {
  it('is what the agent says a command is for, once that is written', () => {
    expect(purposeOf(commandFor('Run the tests', running))).toBe('Run the tests')
    expect(purposeOf(commandFor('Run the tests', { ...running, writing: true }))).toBe('')
  })

  it('is empty for whatever comes without one', () => {
    for (const step of [command('ls'), call('Read'), thought('Hm.')]) {
      expect(purposeOf(step)).toBe('')
    }
  })
})

describe('purposesOf', () => {
  it('has what each command is for once, in their order, and nothing for the rest', () => {
    const steps = [thought('Hm.'), commandFor('Run the tests'), call('Read'), command('ls')]
    const more = [commandFor('List the sources'), commandFor('Run the tests')]
    expect(purposesOf([...steps, ...more])).toEqual(['Run the tests', 'List the sources'])
    expect(purposesOf([call('Read')])).toEqual([])
  })
})

describe('thoughtTitle', () => {
  it('is what stands in bold at the start, or else the first sentence, without its marks', () => {
    expect(title('**Reading the store**\n\nI need to see it.')).toBe('Reading the store')
    expect(title('\n**Reading `a.ts`** I need to')).toBe('Reading a.ts')
    expect(title('I need to see the store. Then I will edit it.')).toBe('I need to see the store.')
    expect(title('先看一下库存。再改。')).toBe('先看一下库存。')
    expect(title('- See [the *docs*](https://a.dev) of snake_case')).toBe(
      'See the docs of snake_case',
    )
    expect(title('')).toBe('')
  })
})

describe('currentCall', () => {
  it('is the one that began last of those that run, sooner one on its way than one being written', () => {
    const [first, last] = [
      call('Read', 'a', { ...running, began: 5 }),
      call('Read', 'b', { ...running, began: 3 }),
    ]
    const written = call('Edit', '', { ...running, began: 9, writing: true })
    expect(currentCall([first, last, thought('Hm.')])).toBe(first)
    expect(currentCall([first, last, written])).toBe(first)
    expect(currentCall([call('Read', 'c', { ended: 4 }), written])).toBe(written)
  })

  it('is the one that was done last between two of them', () => {
    const [long, short] = [call('Bash', 'a', { ended: 9 }), call('Bash', 'b', { ended: 4 })]
    expect(currentCall([long, short, thought('Hm.', running)])).toBe(long)
    // Nothing is known of when they were.
    const [a, b] = [call('Read'), call('Read')]
    expect(currentCall([a, b])).toBe(b)
    expect(currentCall([thought('Hm.')])).toBeNull()
  })
})

const said = (...steps: Step[]) => deedsOf(steps, '/work', en.chatView).map(({ text }) => text)
const reads = (...paths: string[]) => said(...paths.map((path) => ofFile('Read', path)))
const lines = (added: number, removed: number) => ({ lines: { added, removed } })

describe('deedsOf', () => {
  it('has each kind of thing once, in the order it began, with files by their names', () => {
    expect(
      said(
        thought('Hm.'),
        ofFile('Read', '/work/src/a.ts'),
        command('pnpm test'),
        ofFile('Read', '/work/b.ts'),
        ofFile('Read', '/work/src/a.ts'),
        command('pnpm tsc'),
        call('Grep', 'owl'),
        call('WebSearch', 'owls'),
        call('github: get_issue', 'Bug'),
        call('Skill', 'commit'),
        call('TodoWrite'),
      ),
    ).toEqual([
      'Read a.ts, b.ts',
      'Ran 2 commands',
      'Searched 2 times',
      'Used 2 tools',
      'Updated the to-do list',
    ])
  })

  it('says a command that ran alone by what it is for, and counts two of them', () => {
    expect(said(thought('Hm.'), commandFor('Run the tests'))).toEqual(['Run the tests'])
    expect(said(ofFile('Read', '/work/a.ts'), commandFor('Run the tests'))).toEqual([
      'Read a.ts',
      'Run the tests',
    ])
    expect(said(commandFor('Run the tests'), commandFor('Build the app'))).toEqual([
      'Ran 2 commands',
    ])
    expect(said(commandFor('Run the tests'), command('pnpm build'))).toEqual(['Ran 2 commands'])
  })

  it('tells to-dos that it only read from those it updated', () => {
    expect(said(call('TaskList'), call('TaskGet'))).toEqual(['Read the to-do list'])
    expect(said(call('TaskList'), call('TaskUpdate'))).toEqual(['Updated the to-do list'])
  })

  it('names two files at most, and those of the same name by their folders too', () => {
    expect(reads('/work/a', '/work/b', '/work/c', '/work/d')).toEqual(['Read a, b and 2 more'])
    expect(reads('/work/cart/index.ts', '/work/user/index.ts')).toEqual([
      'Read cart/index.ts, user/index.ts',
    ])
    expect(reads('/work/cart/index.ts', '/work/index.ts')).toEqual(['Read cart/index.ts, index.ts'])
  })

  it('counts commands, subagents and tools, a single one too, whatever the agent says of them', () => {
    const read = ofFile('Read', '/work/a.ts')
    const review = call('Agent', 'Review the diff')
    expect(said(read, command('pnpm test'))).toEqual(['Read a.ts', 'Ran a command'])
    expect(said(read, review)).toEqual(['Read a.ts', 'Started a subagent'])
    expect(said(review, call('Task', 'Try it'), command('pnpm test'))).toEqual([
      'Started 2 subagents',
      'Ran a command',
    ])
    expect(said(read, call('github: get_issue', 'Bug'))).toEqual(['Read a.ts', 'Used a tool'])
  })

  it('counts the lines of all the files it changed, a new one as new also once that was changed', () => {
    const steps = [
      ofFile('Write', '/work/new.ts', lines(9, 0)),
      ofFile('Edit', '/work/a.ts', lines(3, 1)),
      ofFile('Edit', '/work/new.ts', lines(2, 2)),
      ofFile('Edit', '/work/b.ts', { status: 'failed' }),
      ofFile('Edit', '/work/a.ts', lines(1, 4)),
    ]
    expect(deedsOf(steps, '/work', en.chatView)).toEqual([
      { text: 'Created new.ts', added: 11, removed: 2 },
      { text: 'Edited a.ts, b.ts', added: 4, removed: 5 },
    ])
  })

  it('has each file that a single call changed by what it did to that', () => {
    const changes = [
      ofFile('Edit', '/work/a.ts', lines(1, 1)),
      ofFile('Write', '/work/new.ts', lines(4, 0)),
      ofFile('Edit', '/work/b.ts', lines(2, 0)),
    ]
    const steps = [call('Edit', '…', { ...lines(7, 1), changes }), ofFile('Edit', '/work/c.ts')]
    expect(deedsOf(steps, '/work', en.chatView)).toEqual([
      { text: 'Edited a.ts, b.ts and 1 more', added: 3, removed: 1 },
      { text: 'Created new.ts', added: 4, removed: 0 },
    ])
  })

  it('has nothing where the agent only thought', () => {
    expect(said(thought('Hm.'))).toEqual([])
  })
})

/** What an agent asks to use `tool`, or by it. */
const ask = (tool: string) => ({ id: 1, tool, input: {}, agent: null, suggestions: [] })

/** What an agent is at that works, unless `content` says other, and took `steps` last, if any. */
const doing = (content: Partial<ChatViewContent>, ...steps: Step[]) =>
  doingOf(
    { ...EMPTY_CHAT_VIEW, status: 'busy', turn: 't', ...content },
    steps.length === 0
      ? { kind: 'prose', id: 'p', text: 'So.' }
      : { kind: 'steps', id: steps[0]!.id, steps },
    '/work',
    ({ tool }) => tool === 'AskUserQuestion',
  )

describe('doingOf', () => {
  const thinking = { id: 't', text: 'Hm.' }
  const answer = { id: 1, text: 'So' }

  it('is what the agent thinks, writes or calls now', () => {
    expect(doing({ status: 'idle' })).toBeNull()
    expect(doing({})).toBe('working')
    expect(doing({ thought: { ...thinking, text: '' } })).toBe('thinking')
    expect(doing({ thought: thinking }, thought('Hm.', running))).toBe('thinking')
    // It is done with that, and writes.
    expect(doing({ thought: { ...thinking, ended: 5 }, answer })).toBe('writing')
    const write = call('Edit', '', { ...running, writing: true })
    const uses = [{ id: write.id, name: 'Edit', input: {} }]
    expect(doing({ answer, calls: uses }, write)).toEqual({ is: 'editing', count: 1 })
  })

  it('goes by the call that began last of those that run, with how many do the same', () => {
    const read = ofFile('Read', '/work/a.ts', running)
    const list = call('List', '.', running)
    const run = command('pnpm test', running)
    expect(doing({}, read, run, list)).toEqual({ is: 'reading', count: 2 })
    expect(doing({}, read, list, run)).toEqual({ is: 'running', count: 1 })
    expect(doing({}, run, call('Grep', 'owl', running))).toBe('searching')
    expect(doing({}, run, call('github: get_issue', 'Bug', running))).toBe('calling')
    expect(doing({}, command('pnpm test'))).toBe('working')
    const changes = [ofFile('Edit', '/work/a.ts', running), ofFile('Write', '/work/b.ts', running)]
    expect(doing({}, call('Edit', '…', { ...running, changes }))).toEqual({
      is: 'editing',
      count: 2,
    })
  })

  it('says what it waits for', () => {
    const waiting = { status: 'waiting' } as const
    expect(doing({ ...waiting, asks: [ask('AskUserQuestion')] })).toBe('awaitsAnswer')
    // It asks one thing after the other.
    expect(doing({ ...waiting, asks: [ask('AskUserQuestion'), ask('Bash')] })).toBe('awaitsAnswer')
    expect(doing({ ...waiting, asks: [ask('Bash'), ask('AskUserQuestion')] })).toBe(
      'awaitsApproval',
    )
    // What it asks is not known here yet, or shows in its terminal alone.
    expect(doing({ ...waiting, asks: [], waitingFor: 'permission prompt' })).toBe('awaitsApproval')
    expect(doing({ ...waiting, asks: [], waitingFor: 'input needed' })).toBe('awaitsAnswer')
    expect(doing({ ...waiting, asks: [] })).toBe('awaitsAnswer')
    // Its turn is over, and something it started goes on.
    const after = { turn: null, hadTurn: true }
    expect(doing(after, command('pnpm dev', running))).toBe('awaitsTasks')
    // A hook of the user's runs, after a command which begins no turn.
    expect(doing({ turn: null })).toBe('working')
  })

  it('is to sum the conversation up in a turn as outside of one, but for what it asks', () => {
    const compacting = true
    expect(doing({ compacting }, command('pnpm test'))).toBe('compacting')
    expect(doing({ compacting, turn: null })).toBe('compacting')
    expect(doing({ compacting, status: 'idle' })).toBeNull()
    expect(doing({ compacting, status: 'waiting', asks: [ask('Bash')] })).toBe('awaitsApproval')
  })
})

const ends = (content: Partial<ChatViewContent>, last?: ShownItem) =>
  endsInWords({ ...EMPTY_CHAT_VIEW, ...content }, last)
const steps = (...of: Step[]): ShownItem => ({ kind: 'steps', id: of[0]!.id, steps: of })

describe('endsInWords', () => {
  it('is so once the agent wrote or thought, not once it called something or was told something', () => {
    expect(ends({}, prose)).toBe(true)
    expect(ends({}, steps(call('Read'), thought('Hm.')))).toBe(true)
    expect(ends({}, steps(thought('Hm.'), call('Read')))).toBe(false)
    expect(ends({}, { kind: 'message', id: 'm', text: 'Go on' })).toBe(false)
    expect(ends({})).toBe(false)
  })

  it('goes by what the agent is writing now', () => {
    const answer = { id: 1, text: 'So' }
    expect(ends({ answer }, steps(call('Read')))).toBe(true)
    const write = call('Edit', '', { ...running, writing: true })
    const uses = [{ id: write.id, name: 'Edit', input: {} }]
    expect(ends({ answer, calls: uses }, steps(write))).toBe(false)
  })
})

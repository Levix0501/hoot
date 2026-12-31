import { PassThrough } from 'node:stream'
import { Terminal as Screen } from '@xterm/headless'
import { expect, it, vi } from 'vitest'
import type { AcpWords } from '../shared/acp-session'
import type { ChatViewAnswer, ChatViewAsk } from '../shared/chat-view'
import { Conversation } from './conversation'
import type { Session } from './session'
import { Terminal } from './terminal'

const words: AcpWords = {
  starting: 'Starting',
  working: 'Working',
  stopped: 'Interrupted',
  compacted: 'Compacted',
  allow: 'Allow',
  deny: 'Deny',
  approvePlan: 'Approve',
  keepPlanning: 'Keep planning',
  model: 'Model',
  effort: 'Effort',
}

/** A terminal as it shows, with what its session is given. */
function start() {
  const conversation = new Conversation()
  const session = {
    send: vi.fn<Session['send']>(async () => true),
    retract: async () => false,
    stop: vi.fn<Session['stop']>(async () => []),
    answer: vi.fn<(ask: ChatViewAsk, answer: ChatViewAnswer) => void>((ask) =>
      conversation.settle(ask.id),
    ),
    changePlan: vi.fn<Session['changePlan']>((ask) => conversation.settle(ask.id)),
    commands: async () => [],
    picture: async () => null,
    rewind: async () => false,
    quit: vi.fn<Session['quit']>(),
  }
  const screen = new Screen({ cols: 60, rows: 30, allowProposedApi: true })
  const stdin = new PassThrough()
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 60, rows: 30 })
  let written = ''
  stdout.on('data', (data: Buffer) => {
    written += data.toString()
    // As a terminal does with a line break a program writes.
    screen.write(data.toString().replaceAll('\n', '\r\n'))
  })
  const tty = { stdin, stdout } as unknown as Pick<NodeJS.Process, 'stdin' | 'stdout'>
  const terminal = new Terminal(conversation, session, words, tty)
  /** What there is to see, without the empty lines. */
  const lines = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    await new Promise<void>((resolve) => screen.write('', resolve))
    const { active } = screen.buffer
    return Array.from({ length: active.length }, (_, y) =>
      active.getLine(y)!.translateToString(true).trimEnd(),
    ).filter((line) => line !== '')
  }
  const type = async (keys: string) => {
    stdin.write(keys)
    // An Escape by itself is told by what does not follow.
    await new Promise((resolve) => setTimeout(resolve, keys === '\x1b' ? 80 : 5))
  }
  return { conversation, session, terminal, lines, type, written: () => written }
}

const ask = (input: Record<string, unknown>): ChatViewAsk => ({
  id: 1,
  tool: 'bash',
  input,
  agent: null,
  suggestions: [],
})

it('shows what is said and done, one under the other, above the line the user writes in', async () => {
  const { conversation, session, lines, type } = start()
  expect(await lines()).toEqual(['Starting…', '>'])
  conversation.isOpen = true
  conversation.changed()
  expect(await lines()).toEqual(['>'])
  await type('Fix the tests')
  expect(await lines()).toEqual(['> Fix the tests'])
  await type('\r')
  expect(session.send).toHaveBeenCalledExactlyOnceWith('Fix the tests')
  conversation.setBusy(true)
  conversation.add([
    { id: 'u', role: 'user', text: 'Fix the tests' },
    { id: 'a', role: 'assistant', text: 'I will.' },
    {
      id: 'c/call',
      role: 'assistant',
      text: '',
      uses: [{ id: 'c', name: 'bash', input: { command: 'npm test' } }],
    },
    {
      id: 'c/result',
      role: 'user',
      text: '',
      results: [{ id: 'c', text: 'No such file', isError: true }],
    },
    {
      id: 'p/call',
      role: 'assistant',
      text: '',
      uses: [{ id: 'p', name: 'exit_plan_mode', input: { plan: '# Small steps\n\n1. One' } }],
    },
    {
      id: 'q/call',
      role: 'assistant',
      text: '',
      uses: [
        { id: 'q', name: 'ask_user_question', input: { questions: [{ question: 'Which?' }] } },
      ],
    },
  ])
  // What is written meanwhile stays where it is.
  await type('And')
  const shown = [
    '> Fix the tests',
    'I will.',
    '• Bash npm test',
    'No such file',
    '• Plan Small steps',
    '• Question Which?',
  ]
  expect(await lines()).toEqual([...shown, 'Working…', '> And'])
  conversation.waiting = ['Later']
  conversation.changed()
  expect(await lines()).toEqual([...shown, '> Later', 'Working…', '> And'])
  conversation.waiting = []
  conversation.setBusy(false)
  conversation.add([{ id: 's', role: 'stopped', text: '' }])
  expect(await lines()).toEqual([...shown, 'Interrupted', '> And'])
})

it('shows what is left once the conversation goes back, and what it asks', async () => {
  const { conversation, lines, type } = start()
  const said = Array.from({ length: 300 }, (_, at) => ({ id: `u${at}`, text: `Message ${at}` }))
  conversation.add(said.map((row) => ({ ...row, role: 'user' })))
  conversation.isOpen = true
  conversation.changed()
  // The last of what came before.
  expect((await lines())[0]).toBe('> Message 100')
  await type('And')
  conversation.goBack('u299')
  expect((await lines())[0]).toBe('> Message 99')
  conversation.ask(ask({ questions: [{ question: 'Which?', options: [{ label: 'One' }] }] }))
  await lines()
  conversation.goBack('u2')
  expect(await lines()).toEqual(['> Message 0', '> Message 1', 'Which?', '  1. One', '> And'])
  conversation.add([{ id: 'a', role: 'assistant', text: 'Hm.' }])
  expect(await lines()).toContain('Hm.')
})

it('takes a paste of several lines as one text, and a return after it, as Hoot sends one', async () => {
  const { conversation, session, terminal, lines, type } = start()
  conversation.isOpen = true
  conversation.changed()
  await type('\x1b[200~One\rTwo\x1b[201~')
  expect(await lines()).toEqual(['> One⏎Two'])
  expect(terminal.text).toBe('One\nTwo')
  await type('\r')
  expect(session.send).toHaveBeenCalledExactlyOnceWith('One\nTwo')
  expect(terminal.text).toBe('')
  // What the user was writing in the chat comes here.
  terminal.text = 'Half\na thought'
  expect(await lines()).toEqual(['> Half⏎a thought'])
})

it('stops the turn with Escape or Ctrl+C, giving back what was yet to be read, and ends with it twice', async () => {
  const { conversation, session, terminal, type } = start()
  conversation.isOpen = true
  session.stop.mockResolvedValueOnce(['Unread'])
  await type('\x1b')
  expect(session.stop).not.toHaveBeenCalled()
  conversation.setBusy(true)
  await type('\x1b')
  expect(session.stop).toHaveBeenCalledOnce()
  expect(terminal.text).toBe('Unread')
  await type('\x03')
  expect(session.stop).toHaveBeenCalledTimes(2)
  conversation.setBusy(false)
  await type('\x03')
  expect(terminal.text).toBe('')
  expect(session.quit).not.toHaveBeenCalled()
  await type('\x03')
  await type('\x03')
  expect(session.quit).toHaveBeenCalled()
})

it('asks in it what the agent asks, and takes the answer there', async () => {
  const { conversation, session, lines, type } = start()
  conversation.isOpen = true
  const given = { command: 'curl x', description: 'See what it answers' }
  const approval = ask({ given, reason: 'Needs the network' })
  conversation.ask(approval)
  const asked = ['Bash curl x', 'Needs the network', '# See what it answers']
  expect(await lines()).toEqual([...asked, '1. Allow  2. Deny', '>'])
  // Neither of the two is no answer.
  await type('maybe\r')
  expect(session.answer).not.toHaveBeenCalled()
  await type('\x151\r')
  expect(session.answer).toHaveBeenLastCalledWith(approval, { allow: true })

  const options = [{ label: 'A' }, { label: 'B' }]
  const questions = ask({
    questions: [
      { id: 'q1', question: 'Which?', options, multiSelect: true },
      { id: 'q2', question: 'Why?', options: [] },
    ],
  })
  conversation.ask(questions)
  expect((await lines()).slice(-4)).toEqual(['Which?', '  1. A', '  2. B', '>'])
  await type('1 2\r')
  await type('It is faster\r')
  expect(session.answer).toHaveBeenLastCalledWith(questions, {
    allow: true,
    answers: { 'Which?': 'A, B', 'Why?': 'It is faster' },
  })

  const intent = { kind: 'plan-review', approve: 'Approve' }
  const plan = ask({ questions: [{ id: 'p', question: 'Go on?', detail: '# Plan', intent }] })
  conversation.ask(plan)
  expect((await lines()).slice(-3)).toEqual(['# Plan', '1. Approve  2. Keep planning', '>'])
  await type('Smaller steps\r')
  expect(session.changePlan).toHaveBeenCalledExactlyOnceWith(plan, 'Smaller steps')
})

it('has nothing in a text do more than show, and leaves the terminal as it was', async () => {
  const { conversation, terminal, lines, written } = start()
  conversation.isOpen = true
  conversation.add([{ id: 'a', role: 'assistant', text: 'Hi\x1b[2J\x1b]0;x\x07!' }])
  expect(await lines()).toEqual(['Hi]0;x!', '>'])
  expect(written()).not.toContain('\x1b]')
  terminal.end('It failed')
  expect(await lines()).toEqual(['Hi]0;x!', 'It failed'])
  const [begun, over] = ['h', 'l'].map((end) => written().indexOf(`\x1b[?2004${end}`))
  expect(begun).not.toBe(-1)
  expect(over).toBeGreaterThan(begun!)
})

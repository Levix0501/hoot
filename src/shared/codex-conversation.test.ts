import { describe, expect, it } from 'vitest'
import type { ChatViewAnswer, ChatViewAsk, ToolCall } from './chat-view'
import {
  asksUser,
  codexAnswers,
  codexAsk,
  codexAskCard,
  codexConversationRows,
  codexEndRows,
  codexItems,
  codexPictures,
  codexQuestions,
  codexReply,
  codexRows,
  codexScript,
  codexTurnOf,
} from './codex-conversation'
import { perFile, type Fields } from './conversation-parts'

const turn = (items: Fields[], more: Fields = {}) => ({
  id: 'u1',
  status: 'completed',
  items,
  ...more,
})
const user = (text: string, ...more: Fields[]) => ({
  type: 'userMessage',
  id: 'm',
  content: [{ type: 'text', text }, ...more],
})
const wrote = (text: string, more: Fields = {}) => ({
  type: 'agentMessage',
  id: 'w',
  text,
  ...more,
})
const ran = (command: string, more: Fields = {}) => ({
  type: 'commandExecution',
  id: 'c',
  command,
  status: 'completed',
  aggregatedOutput: '',
  commandActions: [],
  ...more,
})

/** What a chat view shows of whole turns. */
const itemsOf = (...turns: Fields[]) => codexItems(codexConversationRows(turns), false)
/** That in short: what was written, and the calls by what they are for. */
const shown = (...turns: Fields[]) =>
  itemsOf(...turns).map((item) => {
    if (item.kind === 'calls') return item.calls.map(({ name, subject }) => `${name} ${subject}`)
    if (item.kind === 'notice') return `${item.level}: ${item.text}`
    if (item.kind === 'questions') return `asked: ${item.answers?.join() ?? ''}`
    return item.kind === 'stopped' || item.kind === 'compacted' || item.kind === 'ended'
      ? item.kind
      : item.text
  })
/** The calls of a turn's items, while Codex is `busy`. */
const callsIn = (items: Fields[], busy: boolean): ToolCall[] =>
  codexItems(
    items.flatMap((item) => codexRows('u1', item, 'whole')),
    busy,
  ).flatMap((shows) => (shows.kind === 'calls' ? shows.calls : []))
const callsOf = (item: Fields, busy = false) => callsIn([item], busy)
/** The call of a command that does what `commandActions` say: its name, what for, and its file. */
const looks = (...commandActions: Fields[]) => {
  const { name, subject, file } = callsOf(ran('rg x', { commandActions }))[0]!
  return [name, subject, file]
}
/** The calls of a subagent that did so, one after the other, while Codex is busy. */
const agentCalls = (...kinds: string[]) => {
  const agent = { type: 'subAgentActivity', agentThreadId: 'a1', agentPath: '/root/helper' }
  return callsIn(
    kinds.map((kind, at) => ({ ...agent, id: `${at}`, kind })),
    true,
  )
}

it('takes a command out of the shell Codex runs it in', () => {
  expect(codexScript(`/bin/zsh -lc 'echo "it'\\''s"; ls'`)).toBe(`echo "it's"; ls`)
  expect(codexScript('/bin/bash -c "echo \\"$HOME\\" a\\ b"')).toBe('echo "$HOME" a\\ b')
  expect(codexScript('bash -lc npm\\ test')).toBe('npm test')
  // One of its own, or that is more than that.
  for (const command of ['npm test', "/bin/zsh -lc 'ls' name", 'python -c 1']) {
    expect(codexScript(command)).toBe(command)
  }
})

describe('the conversation', () => {
  it('is what the user and Codex wrote, what it thought, and the calls in between that follow one another as one', () => {
    const plan = { type: 'plan', id: 'p', text: '# Plan' }
    const thought = { type: 'reasoning', id: 'r', summary: ['Hm.'] }
    // One that is not told.
    const kept = { type: 'reasoning', id: 'k', summary: [], content: [] }
    const items = [
      user('Look at it.', { type: 'localImage', path: '/me/a shot.png' }),
      thought,
      wrote('I look.'),
      kept,
      ran('ls'),
      { ...ran('npm test'), id: 'd' },
      plan,
    ]
    expect(shown(turn(items), turn([user('Go on.')], { id: 'u2' }))).toEqual([
      'Look at it. @"/me/a shot.png"',
      'Hm.',
      'I look.',
      ['Shell ls', 'Shell npm test'],
      '# Plan',
      'Go on.',
    ])
  })

  it('has a plan by itself, which says that the user approved it where Codex is told to go by it next', () => {
    const planned = turn([user('Plan it'), { type: 'plan', id: 'p', text: '# Plan' }])
    const after = (text: string) =>
      itemsOf(planned, turn([user(text), wrote('Done.')], { id: 'u2' })).slice(1)
    const plan = { kind: 'plan', id: 'u1/p', text: '# Plan', approved: false }
    expect(after('Implement the plan.')).toMatchObject([
      { ...plan, approved: true },
      { kind: 'prose', text: 'Done.' },
    ])
    expect(after('Smaller steps')).toMatchObject([
      plan,
      { kind: 'message', text: 'Smaller steps' },
      { kind: 'prose' },
    ])
    // Without a plan it is a message as any other.
    expect(itemsOf(turn([user('Implement the plan.')]))).toMatchObject([{ kind: 'message' }])
  })

  it('has what Codex thought in the parts it tells that in, summed up where it does that', () => {
    const times = { startedAtMs: 10, completedAtMs: 90 }
    const thought = { type: 'reasoning', id: 'r', content: ['We need'], ...times }
    const rows = (summary: string[]) => codexRows('u1', { ...thought, summary }, 'whole')
    // The first took as long as all of them.
    expect(rows(['**One**', '**Two**'])).toEqual([
      { id: 'u1/r/0', role: 'thought', text: '**One**', began: 10, ended: 90 },
      { id: 'u1/r/1', role: 'thought', text: '**Two**' },
    ])
    expect(rows([])).toMatchObject([{ id: 'u1/r/0', text: 'We need' }])
    expect(codexRows('u1', thought, 'started')).toEqual([])
  })

  it('has things in the order they began, those without a time after what is before them', () => {
    const items = [
      wrote('last', { startedAtMs: 30 }),
      ran('second', { startedAtMs: 20 }),
      wrote('third'),
      user('first', { startedAtMs: 10 }),
    ]
    expect(shown(turn([{ ...items[3]!, startedAtMs: 10 }, ...items.slice(0, 3)]))).toEqual([
      'first',
      ['Shell second'],
      'third',
      'last',
    ])
  })

  it('has when a message was sent, and whether Codex can go back to before it, by its turn', () => {
    const answer = codexAnswers(
      { id: 1, agent: null, ...codexQuestions(wrote('', { questions: [{ title: 'Why?' }] }))! },
      { 'Why?': 'So' },
    )
    const turns = [
      turn([
        { ...user('Go.'), startedAtMs: 5 },
        wrote('I go.', { startedAtMs: 6 }),
        { ...user('That way.'), id: 'n', startedAtMs: 7 },
      ]),
      turn([user(answer)], { id: 'u2' }),
      turn([ran('ls', { source: 'userShell' })], { id: 'u3' }),
    ]
    const messages = (rewinds?: boolean) =>
      codexConversationRows(turns, rewinds).filter(({ role }) => role === 'user')
    expect(messages(true)).toMatchObject([
      { text: 'Go.', at: 5, rewinds: true },
      { text: 'That way.', at: 7 },
      { text: 'Why?\nSo' },
      {},
    ])
    expect(messages(true).map(({ rewinds }) => rewinds)).toEqual([true, ...Array(3)])
    expect(messages(true).map(({ id }) => codexTurnOf(id))).toEqual(['u1', 'u1', 'u2', 'u3'])
    // Codex cannot in one of an earlier version's.
    expect(messages().map(({ rewinds }) => rewinds)).toEqual(Array(4))
  })

  it('has when each call began and was done, a command by how long it ran', () => {
    const times = (item: Fields) => {
      const { began, ended } = callsOf({ ...ran('ls'), ...item })[0]!
      return [began, ended]
    }
    expect(times({})).toEqual([undefined, undefined])
    expect(times({ startedAtMs: 10, status: 'inProgress' })).toEqual([10, undefined])
    expect(times({ startedAtMs: 10, completedAtMs: 90 })).toEqual([10, 90])
    // It waited to be allowed before, for all of it where it was not.
    const waited = { startedAtMs: 10, completedAtMs: 90 }
    expect(times({ ...waited, durationMs: 20 })).toEqual([70, 90])
    expect(times({ ...waited, durationMs: null, status: 'declined' })).toEqual([
      undefined,
      undefined,
    ])
    // So may a change of files have, which takes no time by itself.
    const changes = [{ path: 'a', kind: { type: 'add' }, diff: 'x\n' }]
    const change = { type: 'fileChange', id: 'f', status: 'completed', changes, ...waited }
    expect(callsOf(change).map(({ began, ended }) => [began, ended])).toEqual([
      [undefined, undefined],
    ])
  })

  it('says how a turn ended, unless it just came to its end', () => {
    expect(codexEndRows('u1', 'completed', null)).toEqual([])
    expect(shown(turn([user('Go.')], { status: 'interrupted' }))).toEqual(['Go.', 'stopped'])
    const error = { message: 'The model is overloaded.' }
    expect(shown(turn([user('Go.')], { status: 'failed', error }))).toEqual([
      'Go.',
      'error: The model is overloaded.',
    ])
    expect(codexEndRows('u1', 'failed', null)).toEqual([])
  })

  it('shows a command of the user’s own as they typed it, with what it printed', () => {
    const own = ran("/bin/zsh -lc 'git status'", {
      source: 'userShell',
      aggregatedOutput: 'clean\n',
    })
    expect(shown(turn([own]))).toEqual(['! git status', 'clean'])
    // As it goes on, each once.
    expect(codexRows('u1', own, 'started')).toMatchObject([{ role: 'user' }])
    expect(codexRows('u1', own, 'done')).toMatchObject([{ role: 'output', text: 'clean\n' }])
  })

  it('shows where Codex wrote what came before down in short', () => {
    expect(shown(turn([{ type: 'contextCompaction', id: 'x' }]))).toEqual(['compacted'])
  })

  it('shows a review as what came of it, not as what its reviewer was asked', () => {
    const asked = turn([user('Review the current code changes.')], { status: 'interrupted' })
    const review = turn(
      [
        { type: 'enteredReviewMode', id: 'e', review: 'current changes' },
        { type: 'exitedReviewMode', id: 'x', review: 'All is well.' },
        wrote('All is well.'),
      ],
      { id: 'u2' },
    )
    expect(shown(asked, review)).toEqual(['Code review started: current changes', 'All is well.'])
    // A message of the user's that was stopped is left.
    expect(shown(asked, asked, review)).toHaveLength(4)
    expect(shown(asked)).toEqual(['Review the current code changes.', 'stopped'])
  })

  it('has an answer to questions under each question, which show nowhere else', () => {
    const ask = codexQuestions(
      wrote('', { questions: [{ title: 'Which color?', options: ['Red'] }, { title: 'Why?' }] }),
    )!
    const text = codexAnswers(
      { id: 1, agent: null, ...ask },
      { 'Which color?': 'Blue', 'Why?': 'So' },
    )
    expect(shown(turn([user(text)]))).toEqual(['Which color?\nBlue\n\nWhy?\nSo'])
    const broken = '<send_user_message_question_reply>Blue</send_user_message_question_reply>'
    expect(shown(turn([user(broken)]))).toEqual(['Blue'])
  })
})

describe('a call', () => {
  it('of a command shows it with what it printed, in the colors of a terminal', () => {
    const [call] = callsOf(
      ran("/bin/zsh -lc 'npm test'", { aggregatedOutput: '\x1b[32mok\x1b[0m\n', exitCode: 0 }),
    )
    expect(call).toMatchObject({
      name: 'Shell',
      subject: 'npm test',
      status: 'done',
      parts: [
        { kind: 'command', text: 'npm test', language: 'sh' },
        { kind: 'output', text: '\x1b[32mok\x1b[0m', failed: false },
      ],
    })
    const [failed] = callsOf(
      ran('false', { status: 'failed', aggregatedOutput: 'no', exitCode: 2 }),
    )
    expect(failed).toMatchObject({ status: 'failed', parts: [{}, { failed: true, exit: 2 }] })
    expect(callsOf(ran('x', { status: 'declined' }))[0]!.status).toBe('failed')
  })

  it('runs only while Codex is busy, and gives a long output by its start and end', () => {
    const running = ran('make', { status: 'inProgress', aggregatedOutput: null })
    expect(callsOf(running, true)[0]!.status).toBe('running')
    expect(callsOf(running)[0]!.status).toBe('done')
    const [long] = callsOf(ran('cat', { aggregatedOutput: `first${'x'.repeat(50_000)}last` }))
    const { text } = long!.parts[1] as { text: string }
    expect(text.length).toBeLessThan(20_010)
    expect([text.startsWith('first'), text.endsWith('last')]).toEqual([true, true])
  })

  it('that only looks at files says what it looks for', () => {
    const read = { type: 'read', name: 'a.ts', path: '/work/a.ts' }
    expect(looks(read)).toEqual(['Read', '/work/a.ts', '/work/a.ts'])
    expect(looks(read, { ...read, name: 'b.ts', path: '/work/b.ts' })).toEqual([
      'Read',
      'a.ts, b.ts',
      null,
    ])
    expect(looks({ type: 'search', query: 'Button', path: null })).toEqual([
      'Search',
      'Button',
      null,
    ])
    expect(looks({ type: 'listFiles', path: 'src' })).toEqual(['List', 'src', null])
    expect(looks(read, { type: 'unknown' })).toEqual(['Shell', 'rg x', null])
  })

  it('that changes files has what it did to each, with its lines', () => {
    const changes = [
      {
        path: '/a.ts',
        kind: { type: 'update', move_path: null },
        diff: '@@ -1 +1,2 @@\n+one\n two\n',
      },
      { path: '/b.ts', kind: { type: 'add' }, diff: 'one\ntwo\n' },
      { path: '/c.ts', kind: { type: 'delete' }, diff: 'gone\n' },
      {
        path: '/d.ts',
        kind: { type: 'update', move_path: '/e.ts' },
        diff: '@@ -1 +1 @@\n-x\n+y\n\nMoved to: /e.ts',
      },
    ]
    const all = callsOf({ type: 'fileChange', id: 'f', status: 'completed', changes })
    expect(all).toMatchObject([
      { id: 'u1/f', name: 'Edit', file: null, lines: { added: 4, removed: 2 }, parts: [] },
    ])
    const calls = all.flatMap(perFile)
    expect(calls.map(({ name, subject, file, lines }) => [name, subject, file, lines])).toEqual([
      ['Edit', '/a.ts', '/a.ts', { added: 1, removed: 0 }],
      ['Write', '/b.ts', '/b.ts', { added: 2, removed: 0 }],
      ['Delete', '/c.ts', '/c.ts', { added: 0, removed: 1 }],
      // It is where it went.
      ['Edit', '/d.ts → /e.ts', '/e.ts', { added: 1, removed: 1 }],
    ])
    expect(calls[0]!.parts).toEqual([
      { kind: 'patch', patch: '--- a//a.ts\n+++ b//a.ts\n@@ -1 +1,2 @@\n+one\n two\n' },
    ])
    expect(calls[1]!.parts).toEqual([{ kind: 'code', text: 'one\ntwo\n', name: '/b.ts' }])
    expect(calls[3]!.parts).toEqual([
      { kind: 'patch', patch: '--- a//d.ts\n+++ b//e.ts\n@@ -1 +1 @@\n-x\n+y\n' },
    ])
    // Nothing was added where it failed.
    const failed = callsOf({ type: 'fileChange', id: 'f', status: 'failed', changes })
    expect(failed).toMatchObject([{ status: 'failed', lines: null }])
    // Of a single file it is no more than that.
    const one = callsOf({ type: 'fileChange', id: 'f', status: 'completed', changes: [changes[0]] })
    expect(one).toMatchObject([{ id: 'u1/f', name: 'Edit', file: '/a.ts' }])
    expect(one[0]).not.toHaveProperty('changes')
  })

  it('of any other tool says which, and what for', () => {
    const mcp = {
      type: 'mcpToolCall',
      id: 't',
      server: 'notes',
      tool: 'add',
      status: 'completed',
      arguments: { title: 'Milk' },
      result: { content: [{ type: 'text', text: 'added' }] },
    }
    expect(callsOf(mcp)[0]).toMatchObject({
      name: 'notes: add',
      subject: 'Milk',
      parts: [{ kind: 'input' }, { kind: 'output', text: 'added' }],
    })
    const error = { message: 'no such note' }
    expect(callsOf({ ...mcp, arguments: {}, status: 'failed', error })[0]).toMatchObject({
      status: 'failed',
      parts: [{ kind: 'output', text: 'no such note', failed: true }],
    })
    const others: [Fields, string][] = [
      [
        { type: 'webSearch', query: 'q', action: { type: 'search', query: 'tides' } },
        'Web search tides',
      ],
      [
        { type: 'webSearch', query: '', action: { type: 'search', queries: ['a', 'b'] } },
        'Web search a, b',
      ],
      [
        { type: 'webSearch', action: { type: 'openPage', url: 'https://a.b' } },
        'Web search https://a.b',
      ],
      [{ type: 'imageView', path: '/a.png' }, 'View image /a.png'],
      [
        { type: 'imageGeneration', revisedPrompt: 'A cat', status: 'completed' },
        'Generate image A cat',
      ],
      [{ type: 'sleep', durationMs: 1_500 }, 'Wait 1.5 s'],
      [{ type: 'dynamicToolCall', tool: 'open', arguments: { url: 'x' }, success: true }, 'open x'],
      [
        {
          type: 'todoList',
          steps: [
            { step: 'Look', status: 'completed' },
            { step: 'Change', status: 'inProgress' },
          ],
        },
        'Plan Change',
      ],
    ]
    for (const [item, call] of others) {
      expect(shown(turn([{ id: 'o', ...item }]))).toEqual([[call]])
    }
  })

  it('has the pictures that came of it, which are told by their number alone', () => {
    const png = 'data:image/png;base64,AAEC'
    const image = { type: 'image', mimeType: 'image/png', data: 'AAEC' }
    const at = { completedAtMs: 5 }
    const items: [Fields, Fields[]][] = [
      [
        {
          type: 'mcpToolCall',
          result: { content: [{ type: 'text', text: 'Here.' }, image, image] },
        },
        [{ uri: png }, { uri: png }],
      ],
      [
        {
          type: 'dynamicToolCall',
          contentItems: [{ type: 'inputText' }, { type: 'inputImage', imageUrl: png }],
        },
        [{ uri: png }],
      ],
      [{ type: 'imageView', path: '/a.png', ...at }, [{ path: '/a.png', at: 5 }]],
      [{ type: 'imageGeneration', result: 'AAEC', savedPath: '/b.png', ...at }, [{ uri: png }]],
      [
        { type: 'imageGeneration', result: '', savedPath: '/b.png', ...at },
        [{ path: '/b.png', at: 5 }],
      ],
    ]
    for (const [item, pictures] of items) {
      expect(codexPictures(item)).toEqual(pictures)
      const rows = codexRows('u1', { id: 'o', ...item }, 'whole')
      expect(JSON.stringify(rows)).not.toContain('AAEC')
      expect(callsOf({ id: 'o', ...item })).toMatchObject([{ pictures: pictures.length }])
    }
    // One it has not looked at yet, and what has none.
    for (const item of [
      { type: 'imageView', path: '/a.png' },
      { type: 'mcpToolCall', result: null },
      { type: 'imageGeneration', result: '', savedPath: null, ...at },
      ran('ls'),
    ]) {
      expect(codexPictures(item)).toEqual([])
      expect(callsOf({ id: 'o', ...item })[0]).not.toHaveProperty('pictures')
    }
  })

  it('of a subagent runs until that came to its end', () => {
    expect(agentCalls('started')).toMatchObject([
      { name: 'Agent', subject: 'helper', status: 'running' },
    ])
    expect(agentCalls('started', 'completed')).toMatchObject([{ status: 'done' }])
    // It can be sent on again.
    const again = agentCalls('started', 'completed', 'interacted')
    expect(again.at(-1)).toMatchObject({ status: 'running' })
  })
})

const COMMAND = 'item/commandExecution/requestApproval'
const FILES = 'item/fileChange/requestApproval'
const QUESTIONS = 'item/tool/requestUserInput'
const TOOL = 'mcpServer/elicitation/request'

const asking = (
  method: string,
  params: Fields,
  changes: unknown = undefined,
): ChatViewAsk | null => {
  const asked = codexAsk(method, params, { changes, folder: '/work' })
  return asked === null ? null : { id: 7, agent: null, ...asked }
}
/** What the chat view shows of a request, and what Codex is answered. */
const asked = (method: string, params: Fields, changes?: unknown) => {
  const ask = asking(method, params, changes)!
  return {
    card: codexAskCard(ask),
    reply: (answer: ChatViewAnswer) => codexReply(ask, answer),
  }
}

describe('what Codex asks', () => {
  it('is to run a command, with why and what else it is allowed', () => {
    const { card, reply } = asked(COMMAND, {
      command: "/bin/zsh -lc 'npm publish'",
      cwd: '/work',
      reason: 'May I publish it?',
      availableDecisions: ['accept', 'cancel'],
    })
    expect(card).toEqual({
      kind: 'approval',
      calls: [
        expect.objectContaining({
          name: 'Shell',
          subject: 'npm publish',
          parts: [
            { kind: 'prose', text: 'May I publish it?' },
            { kind: 'command', text: 'npm publish', language: 'sh' },
          ],
        }),
      ],
      always: null,
    })
    expect(reply({ allow: true })).toEqual({ decision: 'accept' })
    // Which stops the turn, as in the terminal.
    expect(reply({ allow: false })).toEqual({ decision: 'cancel' })
    const elsewhere = asked(COMMAND, {
      command: 'ls',
      cwd: '/etc',
      additionalPermissions: { network: true },
    })
    expect(elsewhere.card).toMatchObject({
      calls: [
        {
          parts: [{ text: 'ls' }, { input: { cwd: '/etc', permissions: { network: true } } }],
        },
      ],
    })
  })

  it('says what allowing a command from now on takes in, and gives Codex its own word for it', () => {
    const lasting = (decision: unknown, more: Fields = {}) => {
      const { card, reply } = asked(COMMAND, {
        command: 'touch a',
        availableDecisions: ['accept', decision, 'cancel'],
        ...more,
      })
      return [card.kind === 'approval' && card.always, reply({ allow: true, always: true })]
    }
    expect(lasting('acceptForSession')).toEqual([
      { kind: 'these', these: ['touch a'], session: true },
      { decision: 'acceptForSession' },
    ])
    const rule = { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['npm', 'run'] } }
    expect(lasting(rule)).toEqual([
      { kind: 'these', these: ['npm run *'], session: false },
      { decision: rule },
    ])
    const host = { networkApprovalContext: { host: 'npmjs.org', protocol: 'https' } }
    const network = {
      applyNetworkPolicyAmendment: {
        network_policy_amendment: { host: 'npmjs.org', action: 'allow' },
      },
    }
    expect(lasting(network, host)[0]).toEqual({
      kind: 'these',
      these: ['npmjs.org'],
      session: false,
    })
    expect(asked(COMMAND, { command: 'npm i', ...host }).card).toMatchObject({
      calls: [{ name: 'Network', subject: 'npmjs.org' }],
    })
    // Nothing for good that Hoot cannot say.
    const several = { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['a\nb'] } }
    for (const decision of [several, 'somethingNew', { somethingNew: {} }]) {
      expect(lasting(decision)).toEqual([null, { decision: 'accept' }])
    }
  })

  it('is to change files, each a call, and none it cannot say of', () => {
    const changes = [
      { path: '/work/a.ts', kind: { type: 'add' }, diff: 'one\n' },
      { path: '/work/b.ts', kind: { type: 'delete' }, diff: 'two\n' },
    ]
    const { card, reply } = asked(FILES, { reason: 'Outside.', grantRoot: '/work' }, changes)
    expect(card).toMatchObject({
      kind: 'approval',
      calls: [
        {
          name: 'Write',
          parts: [
            { kind: 'prose', text: 'Outside.' },
            { kind: 'input', input: { root: '/work' } },
            { text: 'one\n' },
          ],
        },
        { name: 'Delete', parts: [{ text: 'two\n' }] },
      ],
      always: { kind: 'files', files: ['/work/a.ts', '/work/b.ts'] },
    })
    expect(reply({ allow: true, always: true })).toEqual({ decision: 'acceptForSession' })
    expect(asking(FILES, {})).toBeNull()
  })

  it('is to call the tool of an MCP server, but no form of its', () => {
    const about = {
      codex_approval_kind: 'mcp_tool_call',
      tool_name: 'add',
      tool_params: { text: 'milk' },
      persist: ['session', 'always'],
    }
    const { card, reply } = asked(TOOL, { serverName: 'notes', _meta: about })
    expect(card).toMatchObject({
      calls: [{ name: 'notes: add', parts: [{ kind: 'input', input: { text: 'milk' } }] }],
      always: { these: ['notes: add'], session: true },
    })
    expect(reply({ allow: true })).toEqual({ action: 'accept', content: null, _meta: null })
    expect(reply({ allow: true, always: true })).toMatchObject({ _meta: { persist: 'session' } })
    expect(reply({ allow: false })).toMatchObject({ action: 'cancel' })
    expect(asking(TOOL, { serverName: 'notes', requestedSchema: {} })).toBeNull()
  })

  it('is questions, whose other answers are the words of the user', () => {
    const questions = [
      {
        id: 'q1',
        header: 'Color',
        question: 'Which?',
        options: [{ label: 'Red', description: 'r' }],
      },
      { id: 'q2', header: 'Size', question: 'How big?', options: null },
    ]
    const { card, reply } = asked(QUESTIONS, { questions })
    expect(card).toEqual({
      kind: 'questions',
      questions: [
        {
          question: 'Which?',
          header: 'Color',
          options: [{ label: 'Red', description: 'r', preview: null }],
          several: false,
        },
        { question: 'How big?', header: 'Size', options: [], several: false },
      ],
    })
    expect(reply({ allow: true, answers: { 'Which?': 'Red', 'How big?': 'medium' } })).toEqual({
      answers: { q1: { answers: ['Red'] }, q2: { answers: ['user_note: medium'] } },
    })
    // There is no such answer.
    expect(reply({ allow: false })).toBeNull()
    // One that is not to be seen is the terminal's to ask.
    expect(asking(QUESTIONS, { questions: [{ ...questions[0], isSecret: true }] })).toBeNull()
  })

  it('is whether to go on with a plan, which the conversation ends with', () => {
    const ask = { id: 7, agent: null, tool: 'plan', input: {}, suggestions: [] }
    expect(codexAskCard(ask)).toEqual({ kind: 'plan', plan: null, modes: [] })
  })

  it('waits for the user for some of the requests the server makes', () => {
    expect([COMMAND, FILES, QUESTIONS, TOOL].every(asksUser)).toBe(true)
    // What only the terminal can answer waits, too.
    expect(asksUser('item/permissions/requestApproval')).toBe(true)
    expect(asking('item/permissions/requestApproval', {})).toBeNull()
    expect(asksUser('item/tool/call')).toBe(false)
  })

  it('can be questions it goes on without an answer to, which a message answers', () => {
    expect(codexQuestions(wrote('Which?'))).toBeNull()
    const ask = codexQuestions(wrote('', { questions: [{ title: 'Which?', options: ['Red'] }] }))!
    expect(codexAskCard({ id: 7, agent: null, ...ask })).toMatchObject({
      kind: 'questions',
      questions: [{ question: 'Which?', options: [{ label: 'Red' }] }],
    })
    const message = codexAnswers({ id: 7, agent: null, ...ask }, { 'Which?': 'Blue' })
    const [open, replies, close] = message.split('\n')
    expect([open, close]).toEqual([
      '<send_user_message_question_reply>',
      '</send_user_message_question_reply>',
    ])
    expect(JSON.parse(replies!)).toEqual([
      {
        answer: 'Blue',
        question: 'Which?',
        questionItemId: JSON.stringify(['request_user_input_async', 'w', 0]),
      },
    ])
  })
})

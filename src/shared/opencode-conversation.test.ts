import { describe, expect, it } from 'vitest'
import type { ChatViewAsk, ToolCall } from './chat-view'
import { perFile, type Fields } from './conversation-parts'
import {
  openCodeAnswers,
  openCodeAskCard,
  openCodeItems,
  openCodeMessageText,
  openCodePermission,
  openCodeQuestions,
  openCodeRows,
  openCodeTextRow,
} from './opencode-conversation'

let lastId = 0
const message = (type: string, more: Fields = {}): Fields => ({
  id: `msg_${(lastId += 1)}`,
  type,
  ...more,
})
const user = (text: string, more: Fields = {}) => message('user', { text, ...more })
/** A step of the agent's: texts as they are, and calls of tools. */
const step = (content: (string | Fields)[], more: Fields = {}) =>
  message('assistant', {
    agent: 'build',
    content: content.map((part) =>
      typeof part === 'string' ? { type: 'text', text: part } : part,
    ),
    ...more,
  })
const idle = (outcome = 'succeeded', more: Fields = {}) => message('idle', { outcome, ...more })
const tool = (name: string, input: unknown, more: Fields = {}): Fields => ({
  type: 'tool',
  id: `call_${(lastId += 1)}`,
  name,
  state: { status: 'completed', input, content: [], metadata: {}, ...more },
})
const says = (text: string) => ({ content: [{ type: 'text', text }] })

/** What a chat view shows of messages. */
const itemsOf = (...messages: Fields[]) => openCodeItems(openCodeRows(messages), false)
/** That in short: what was written, and the calls by what they are for. */
const shown = (...messages: Fields[]) =>
  itemsOf(...messages).map((item) => {
    if (item.kind === 'calls') return item.calls.map(({ name, subject }) => `${name} ${subject}`)
    if (item.kind === 'notice') return `${item.level}: ${item.text}`
    if (item.kind === 'questions') return `asked: ${item.answers?.join() ?? ''}`
    return item.kind === 'stopped' || item.kind === 'compacted' || item.kind === 'ended'
      ? item.kind
      : item.text
  })
/** The calls of messages, while OpenCode is `busy`. */
const callsIn = (messages: Fields[], busy: boolean): ToolCall[] =>
  openCodeItems(openCodeRows(messages), busy).flatMap((item) =>
    item.kind === 'calls' ? item.calls : [],
  )
const callsOf = (part: Fields, busy = false) => callsIn([step([part])], busy)
/** What there is to see of a file that was read. */
const read = (more: Fields) => callsOf(tool('read', { path: 'a.ts' }, more))[0]!.parts

const file = (uri: string, name: string) => ({
  mime: 'image/png',
  name,
  source: { type: 'uri', uri },
})

describe('the conversation', () => {
  it('is what the user and OpenCode wrote, what it thought, and the calls in between that follow one another as one', () => {
    const thought = { type: 'reasoning', text: 'Hm.' }
    // One its provider does not tell.
    const kept = { type: 'reasoning', text: '' }
    expect(
      shown(
        user('Look at it.'),
        step([thought, 'I look.', tool('read', { path: 'a.txt' }), tool('glob', { pattern: '*' })]),
        step([kept, tool('shell', { command: 'npm test' })]),
        step(['  ', 'Done.']),
        idle(),
        user('Go on.'),
      ),
    ).toEqual([
      'Look at it.',
      'Hm.',
      'I look.',
      ['Read a.txt', 'Glob *', 'Shell npm test'],
      'Done.',
      'Go on.',
    ])
  })

  it('has when each message was sent, before which OpenCode can go back', () => {
    const own = message('shell', { command: 'ls', time: { created: 7 } })
    const rows = openCodeRows([user('Look.', { time: { created: 5 } }), user('Go on.'), own])
    expect(rows.map(({ at, rewinds }) => [at, rewinds])).toEqual([
      [5, true],
      [undefined, true],
      [undefined, undefined],
    ])
  })

  it('has when OpenCode began with each call and thought, and was done', () => {
    const times = [{ created: 5 }, { created: 5, ran: 10 }, { created: 5, ran: 10, completed: 90 }]
    const thought = { type: 'reasoning', text: 'Hm.', time: { created: 5, completed: 90 } }
    expect(itemsOf(step([thought]))).toMatchObject([{ kind: 'thought', began: 5, ended: 90 }])
    const calls = times.flatMap((time) => callsOf({ ...tool('shell', { command: 'ls' }), time }))
    expect(calls.map(({ began, ended }) => [began, ended])).toEqual([
      [5, undefined],
      [5, undefined],
      [5, 90],
    ])
  })

  it('names the pictures of a message after its text, by their paths', () => {
    const files = [
      file('file:///me/a%20shot.png', 'a shot.png'),
      file('file:///me/notes.txt', 'notes.txt'),
    ]
    expect(openCodeMessageText({ text: 'Look.', files })).toBe('Look. @"/me/a shot.png"')
    expect(
      openCodeMessageText({ text: '', files: [file('file:///C:/me/shot.png', 'shot.png')] }),
    ).toBe('@C:\\me\\shot.png')
    // Without a text, by what comes with it.
    const pasted = { mime: 'image/png', name: 'clipboard', source: { type: 'inline' } }
    expect(openCodeMessageText({ text: '', files: [pasted], skills: [{ name: 'tidy' }] })).toBe(
      'clipboard tidy',
    )
    expect(shown(user(' '))).toEqual([])
  })

  it('waits with what comes after a text until that is written', () => {
    const writing = step(['Once.', 'upon', tool('read', { path: 'a.txt' })])
    const messages = [user('Tell.'), writing, user('More.')]
    const texts = (row: string) => row === openCodeTextRow(writing.id, 'text', 1)
    expect(openCodeRows(messages, texts).map(({ text }) => text)).toEqual(['Tell.', 'Once.'])
    expect(openCodeRows(messages)).toHaveLength(5)
    const thinks = step(['So.', { type: 'reasoning', text: 'Hm' }, 'Done.'])
    const isThought = (row: string) => row === openCodeTextRow(thinks.id, 'reasoning', 0)
    expect(openCodeRows([thinks], isThought).map(({ text }) => text)).toEqual(['So.'])
  })

  it('says how a turn ended, unless it just came to its end, and what went wrong once', () => {
    const stopped = { type: 'aborted', message: 'Step interrupted' }
    expect(shown(step(['So'], { error: stopped }), idle('interrupted'))).toEqual(['So', 'stopped'])
    const error = { type: 'api', message: 'The model is overloaded.' }
    const failed = 'error: The model is overloaded.'
    expect(shown(step([], { error }), idle('failed', { error }))).toEqual([failed])
    expect(shown(user('Go.'), idle('failed', { error }))).toEqual(['Go.', failed])
    // What it tries again after.
    expect(shown(step([], { retry: { attempt: 1, error } }))).toEqual([failed])
  })

  it('shows a command of the user’s own as they typed it, with what it printed', () => {
    const own = message('shell', { command: 'git status', output: { output: 'clean\n' } })
    // OpenCode then tells the agent of it.
    const told = message('synthetic', { text: 'The following…', metadata: { source: 'shell' } })
    expect(shown(own, told)).toEqual(['! git status', 'clean'])
    expect(shown(message('shell', { command: 'sleep 9' }))).toEqual(['! sleep 9'])
  })

  it('shows where OpenCode wrote what came before down in short', () => {
    const done = message('compaction', { status: 'completed', summary: '## Objective' })
    expect(itemsOf(done)).toMatchObject([{ kind: 'compacted', summary: '## Objective' }])
    const failed = (type: string) =>
      message('compaction', { status: 'failed', error: { type, message: 'It is too long.' } })
    expect(shown(failed('compaction.failed'))).toEqual(['error: It is too long.'])
    expect(shown(failed('aborted'), message('compaction', { status: 'running' }))).toEqual([])
  })

  it('says what else happened in the words of OpenCode', () => {
    const [sonnet, opus] = [
      { providerID: 'p', id: 'sonnet' },
      { providerID: 'p', id: 'opus' },
    ]
    const high = { ...opus, variant: 'high' }
    const task = { description: 'npm  run\nbuild', text: 'x' }
    const ended = (source: string, state: string) =>
      message('synthetic', { ...task, metadata: { source, state } })
    expect(
      shown(
        message('agent-switched', { agent: 'plan', previous: 'build' }),
        message('model-switched', { model: high, previous: sonnet }),
        message('model-switched', { model: opus, previous: high }),
        message('location-switched', { location: { directory: '/other' } }),
        message('skill', { name: 'tidy', text: 'Tidy.' }),
        ended('shell', 'completed'),
        ended('codemode', 'error'),
        ended('goal', 'completed'),
      ),
    ).toEqual([
      'Switched agent from Build to Plan',
      'Switched model to opus (high)',
      'Switched variant to default',
      'Moved to /other',
      'Skill tidy',
      'Shell finished · npm run build',
      'Script failed · npm run build',
      'npm run build',
    ])
    // Neither what a conversation starts with, nor what is meant for the agent alone.
    expect(
      shown(
        message('agent-switched', { agent: 'build' }),
        message('model-switched', { model: opus }),
        message('model-switched', { model: { ...opus, variant: 'default' }, previous: opus }),
        message('system', { text: 'New skills.', description: 'Instructions updated' }),
      ),
    ).toEqual([])
  })
})

/** A command that is done, with what it printed and OpenCode wrote after that. */
const ended = (texts: string[], metadata: Fields) => {
  const content = texts.map((text) => ({ type: 'text', text }))
  return callsOf(tool('shell', { command: 'x' }, { content, metadata }))[0]
}

const ran = (exit: number) =>
  callsOf(
    tool(
      'shell',
      { command: 'npm test\n' },
      { ...says('\x1b[32mok\x1b[0m\n'), metadata: { exit } },
    ),
  )

const answered = (state: string) =>
  message('synthetic', {
    description: 'Make a file',
    text: `<background-result kind="subagent" state="${state}">\nIt is **there**.\n</background-result>`,
    metadata: { source: 'subagent', childID: 'ses_child', agent: 'General', state },
  })

const search = (text: string) => callsOf(tool('websearch', { query: 'owls' }, says(text)))

describe('a call', () => {
  it('of a command shows it with what it printed, and failed where that did', () => {
    expect(ran(0)).toMatchObject([
      {
        name: 'Shell',
        subject: 'npm test',
        status: 'done',
        parts: [
          { kind: 'command', text: 'npm test\n', language: 'sh' },
          { kind: 'output', text: '\x1b[32mok\x1b[0m', failed: false },
        ],
      },
    ])
    expect(ran(2)).toMatchObject([{ status: 'failed', parts: [{}, { failed: true, exit: 2 }] }])
  })

  it('of a command has what that ended with, and not the words of OpenCode for it', () => {
    expect(ended(['1 failed\n', 'Exit code: 3'], { exit: 3 })).toMatchObject({
      status: 'failed',
      parts: [{}, { text: '1 failed', failed: true, exit: 3 }],
    })
    expect(ended(['(no output)', 'Exit code: 1'], { exit: 1 })).toMatchObject({
      status: 'failed',
      parts: [{}, { text: '', failed: true, exit: 1 }],
    })
    expect(ended(['(no output, exit code 0)'], { exit: 0 })).toMatchObject({
      status: 'done',
      parts: [{ kind: 'command' }],
    })
    // One that a signal ended has its code in these words alone.
    const stopped = 'Command timed out after 2 seconds.\nExit code: 143 (SIGTERM)'
    expect(ended(['half\n', stopped], { signal: 'SIGTERM' })).toMatchObject({
      status: 'failed',
      parts: [{}, { text: 'half\n\nCommand timed out after 2 seconds.', exit: 143 }],
    })
    // As earlier versions say it.
    expect(ended(['1 failed\n', 'Exited with code 3'], { exit: 3 })).toMatchObject({
      status: 'failed',
      parts: [{}, { text: '1 failed', exit: 3 }],
    })
    expect(ended(['half\n', 'Killed by SIGTERM'], { signal: 'SIGTERM' })?.status).toBe('failed')
    expect(ended(['Timed out before completion'], { timeout: true })?.status).toBe('failed')
    // What it printed itself is all there.
    const own = 'Exit code: 2'
    expect(ended([own], { exit: 0 })).toMatchObject({ status: 'done', parts: [{}, { text: own }] })
    const running = tool('shell', { command: 'x' }, { status: 'running', ...says(own) })
    expect(callsOf(running, true)).toMatchObject([
      { status: 'running', parts: [{}, { text: own }] },
    ])
  })

  it('runs only while OpenCode is busy, and shows before it is written in full', () => {
    const running = tool('shell', { command: 'sleep 9' }, { status: 'running' })
    expect(callsOf(running, true)).toMatchObject([{ status: 'running' }])
    expect(callsOf(running)).toMatchObject([{ status: 'done' }])
    const begun = tool('write', '{"path":"a', { status: 'streaming' })
    expect(callsOf(begun, true)).toMatchObject([
      { name: 'Write', subject: '', status: 'running', parts: [] },
    ])
  })

  it('that failed says why, after what it printed', () => {
    const error = { type: 'aborted', message: 'Tool execution interrupted' }
    const failed = tool('shell', { command: 'x' }, { status: 'error', ...says('half'), error })
    expect(callsOf(failed)).toMatchObject([
      { status: 'failed', parts: [{}, { text: 'half\nTool execution interrupted', failed: true }] },
    ])
    // Stopped before OpenCode had written what to do, it is no call at all.
    expect(callsOf(tool('shell', {}, { status: 'error', error }))).toEqual([])
    const none = tool('list', {}, { status: 'error', error: { type: 'other', message: 'No' } })
    expect(callsOf(none)).toMatchObject([{ status: 'failed' }])
  })

  it('that changes a file shows what changed in it', () => {
    const patch = 'Index: a.txt\n====\n--- a.txt\n+++ a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n'
    const files = [
      { file: 'a.txt', patch, status: 'modified', additions: 1, deletions: 1 },
      {
        file: 'b.txt',
        patch: '@@ -0,0 +1,2 @@\n+x\n+y\n',
        status: 'added',
        additions: 2,
        deletions: 0,
      },
      {
        file: 'c.txt',
        patch: '@@ -1,1 +0,0 @@\n-z\n',
        status: 'deleted',
        additions: 0,
        deletions: 1,
      },
    ]
    const all = callsOf(tool('patch', { patchText: '…' }, { metadata: { files } }))
    expect(all).toMatchObject([{ name: 'Edit', file: null, lines: { added: 3, removed: 2 } }])
    const [edit, write, gone] = all.flatMap(perFile)
    expect(edit).toMatchObject({
      name: 'Edit',
      file: 'a.txt',
      lines: { added: 1, removed: 1 },
      parts: [
        {
          kind: 'patch',
          patch: '--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n',
        },
      ],
    })
    expect(write).toMatchObject({ name: 'Write', parts: [{ kind: 'code', text: 'x\ny' }] })
    expect(gone).toMatchObject({ name: 'Delete', lines: { added: 0, removed: 1 } })
  })

  it('that changes a file shows what it is to change until then', () => {
    const running = (name: string, input: Fields) =>
      callsOf(tool(name, input, { status: 'running' }), true)[0]
    expect(running('edit', { path: 'a.txt', oldString: 'two', newString: 'TWO' })).toMatchObject({
      name: 'Edit',
      subject: 'a.txt',
      parts: [{ kind: 'edit', name: 'a.txt', before: 'two', after: 'TWO' }],
    })
    const patchText = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch'
    expect(running('patch', { patchText })).toMatchObject({ name: 'Edit', file: 'src/a.ts' })
    // OpenCode tells no change of a file it made.
    expect(callsOf(tool('write', { path: 'b.txt', content: 'x\ny\n' }))).toMatchObject([
      { name: 'Write', lines: { added: 2, removed: 0 }, parts: [{ kind: 'code', text: 'x\ny\n' }] },
    ])
    // Nor does an earlier one of a file that was there, but says that it was.
    const over = says('Wrote file successfully: b.txt')
    expect(callsOf(tool('write', { path: 'b.txt', content: 'x' }, over))).toMatchObject([
      { name: 'Edit', file: 'b.txt', lines: null, parts: [{ kind: 'code', text: 'x' }] },
    ])
  })

  it('of any other tool says which, and what for', () => {
    const todos = [
      { content: 'Look', status: 'completed' },
      { content: 'Build', status: 'in_progress' },
    ]
    expect(
      shown(
        step([
          tool('grep', { pattern: 'TODO', path: 'src' }),
          tool('webfetch', { url: 'https://hoot.dev' }),
          tool('websearch', { query: 'owls' }),
          tool('skill', { id: 'tidy' }),
          tool('execute', { code: 'const a = 1\nreturn a' }),
          tool('todowrite', { todos }),
          tool('linear_get_issue', { id: 7, title: 'Seven' }),
          // As earlier versions named it.
          tool('bash', { command: 'ls' }),
        ]),
      ),
    ).toEqual([
      [
        'Grep TODO',
        'WebFetch https://hoot.dev',
        'Web search owls',
        'Skill tidy',
        'Script const a = 1',
        'TodoWrite Build',
        'linear_get_issue Seven',
        'Shell ls',
      ],
    ])
    const dropped = { content: 'Ship', status: 'cancelled' }
    expect(callsOf(tool('todowrite', { todos: [...todos, dropped] }))[0]!.parts).toEqual([
      {
        kind: 'todos',
        todos: [
          { text: 'Look', status: 'done' },
          { text: 'Build', status: 'now' },
          { text: 'Ship', status: 'dropped' },
        ],
      },
    ])
    expect(callsOf(tool('linear_get_issue', { id: 7 }, says('Seven')))[0]!.parts).toEqual([
      { kind: 'input', input: { id: 7 } },
      { kind: 'output', text: 'Seven', failed: false },
    ])
  })

  it('of a search has the pages that it found, with some of what they say', () => {
    const found = [
      '## [Owls [birds]](https://a.dev/Owl_(bird))\nPublished: 2026-07-25T00:00:00.000Z\n\nAn owl\n\nhunts.',
      '## [https://b.dev](https://b.dev)',
      '## [Bats](https://c.dev)\n\nA bat',
    ]
    expect(search(found.join('\n\n'))).toMatchObject([
      {
        name: 'Web search',
        subject: 'owls',
        parts: [
          {
            kind: 'pages',
            pages: [
              {
                title: 'Owls [birds]',
                address: 'https://a.dev/Owl_(bird)',
                excerpt: 'An owl\n\nhunts.',
              },
              { title: 'https://b.dev', address: 'https://b.dev', excerpt: '' },
              { title: 'Bats', address: 'https://c.dev', excerpt: 'A bat' },
            ],
          },
        ],
      },
    ])
    expect(search('No search results found. Please try a different query.')[0]!.parts).toEqual([
      { kind: 'pages', pages: [] },
    ])
    // As a version that lists them in another way has them.
    expect(search('Title: Owls')[0]!.parts).toEqual([
      { kind: 'output', text: 'Title: Owls', failed: false },
    ])
  })

  it('of a file that was read has its lines, and not what OpenCode says around them', () => {
    expect(read(says('Read file a.ts, lines 1-2\n1: const a = 1\n2: '))).toEqual([
      { kind: 'output', text: '1: const a = 1\n2:', failed: false },
    ])
    const more = '[Output truncated. Continue reading with offset: 10]'
    expect(read(says(`Read file a.ts, lines 9-9\n9: const a = 1\n${more}`))).toEqual([
      { kind: 'output', text: '9: const a = 1', failed: false },
    ])
    expect(read({ status: 'error', error: { message: 'File not found: a.ts' } })).toEqual([
      { kind: 'output', text: 'File not found: a.ts', failed: true },
    ])
    for (const [said, text] of [
      ['Read directory src, entries 1-1\na.ts', 'a.ts'],
      ['Read file a.ts, lines 3-3 (offset 9 is past the end; the file has 3 lines)\n3: a', '3: a'],
      [
        'Read file a.js, line 1\n1: [line 1 is 2.0 MB; only …]\nvar a',
        '1: [line 1 is 2.0 MB; only …]\nvar a',
      ],
      ['Read file about, and more\n1: a', 'Read file about, and more\n1: a'],
    ] as const) {
      expect(read(says(said))).toEqual([{ kind: 'output', text, failed: false }])
    }
    expect(read(says('Read file a.ts, 0 lines'))).toEqual([])
    expect(read(says('Read directory src, 0 entries'))).toEqual([])
  })

  it('has the pictures that came of it, which are told by their number alone', () => {
    const image = { type: 'file', mime: 'image/png', name: 'a.png' }
    const text = { type: 'text', text: 'Image read successfully' }
    const pdf = { type: 'file', mime: 'application/pdf' }
    expect(callsOf(tool('shots_take', {}, { content: [text, image, pdf, image] }))).toMatchObject([
      { pictures: 2, parts: [{ kind: 'output', text: 'Image read successfully' }] },
    ])
    // Of a picture it read OpenCode says no more than that.
    expect(callsOf(tool('read', { path: 'a.png' }, { content: [text, image] }))).toMatchObject([
      { name: 'Read', file: 'a.png', pictures: 1, parts: [] },
    ])
    const [other] = callsOf(tool('read', { path: 'a.pdf' }, { content: [text, pdf] }))
    expect(other).toMatchObject({ parts: [{ kind: 'output' }] })
    expect(other).not.toHaveProperty('pictures')
  })

  it('that asks something is its questions, with what the user answered to each', () => {
    const questions = [
      { question: 'Which color?', header: 'Color', options: [{ label: 'Red' }] },
      { question: 'Which sizes?', options: [], multiple: true },
    ]
    const asked = (more: Fields) => itemsOf(step([tool('question', { questions }, more)]))
    const answers = [['Red'], ['S', 'other']]
    expect(asked({ status: 'running' })).toMatchObject([
      {
        kind: 'questions',
        questions: [
          { question: 'Which color?', header: 'Color', options: [{ label: 'Red' }] },
          { question: 'Which sizes?', several: true },
        ],
        answers: null,
      },
    ])
    expect(asked({ metadata: { answers } })).toMatchObject([
      { kind: 'questions', answers: ['Red', 'S, other'] },
    ])
    const failed = (why: string) => asked({ status: 'error', error: { message: why } })
    expect(failed('The user dismissed this question')).toMatchObject([
      { kind: 'questions', answers: ['', ''] },
    ])
    // What went wrong is a call as any other.
    expect(failed('Too many questions')).toMatchObject([
      { kind: 'calls', calls: [{ status: 'failed', subject: 'Which color?' }] },
    ])
    expect(itemsOf(step([tool('question', '{"ques', { status: 'streaming' })]))).toEqual([])
  })

  it('of a subagent runs until that has answered, which shows with it', () => {
    const input = { agent: 'general', description: 'Make a file', prompt: 'Make it.' }
    const began = step([
      tool('subagent', input, {
        ...says('The subagent is working in the background.'),
        metadata: { sessionID: 'ses_child', status: 'running' },
      }),
    ])
    const prompt = { kind: 'prose', text: 'Make it.' }
    expect(callsIn([began], true)).toMatchObject([
      { name: 'Agent', subject: 'Make a file', status: 'running', parts: [prompt] },
    ])
    const after = [began, idle(), answered('completed'), step(['Good.'])]
    expect(callsIn(after, true)).toMatchObject([
      { status: 'done', parts: [prompt, { kind: 'prose', text: 'It is **there**.' }] },
    ])
    expect(shown(...after)).toEqual([
      ['Agent Make a file'],
      'General finished · Make a file',
      'Good.',
    ])
    expect(callsIn([began, answered('error')], true)).toMatchObject([{ status: 'failed' }])
    // One that is waited for.
    const waited = tool('subagent', input, { ...says('There.'), metadata: { sessionID: 'c' } })
    expect(callsOf(waited)).toMatchObject([{ status: 'done', parts: [prompt, { text: 'There.' }] }])
  })
})

const ask = (request: Fields, part: Fields | null): ChatViewAsk => ({
  id: 1,
  agent: null,
  ...openCodePermission(request, part),
})

const option = (label: string) => ({ value: label, label, description: `${label}!` })

const card = (request: Fields, part: Fields | null) => {
  const asked = openCodeAskCard(ask(request, part))
  if (asked.kind !== 'approval') throw new Error(`It asks for ${asked.kind}.`)
  return asked
}

describe('what OpenCode asks', () => {
  it('is to run a command, with all of it and what else it is to do', () => {
    const input = { command: 'echo hi; ls\n', workdir: 'src', background: false, timeout: 9 }
    const request = { action: 'shell', resources: ['echo hi', 'ls'], save: ['echo *', 'ls *'] }
    expect(card(request, tool('shell', input, { status: 'running' }))).toEqual({
      kind: 'approval',
      calls: [
        {
          id: '1',
          name: 'Shell',
          subject: 'echo hi; ls',
          file: null,
          lines: null,
          status: 'done',
          parts: [
            { kind: 'command', text: 'echo hi; ls\n', language: 'sh' },
            { kind: 'input', input: { workdir: 'src' } },
          ],
        },
      ],
      always: { kind: 'these', these: ['echo *', 'ls *'], session: false },
    })
    // One in a script, whose call has the script alone.
    const script = tool('execute', { code: 'await tools.shell({})' }, { status: 'running' })
    expect(card({ ...request, save: undefined }, script)).toMatchObject({
      calls: [{ name: 'Shell', parts: [{ text: 'echo hi\nls' }] }],
      always: null,
    })
  })

  it('is to change files, each a call', () => {
    const files = [
      {
        file: 'a.txt',
        patch: '@@ -1 +1 @@\n-a\n+b\n',
        status: 'modified',
        additions: 1,
        deletions: 1,
      },
      { file: 'b.txt', patch: '@@ -0,0 +1 @@\n+x\n', status: 'added', additions: 1, deletions: 0 },
    ]
    const metadata = { filepath: 'a.txt, b.txt', diff: '…', files }
    const request = { action: 'edit', resources: ['a.txt', 'b.txt'], save: ['*'], metadata }
    const part = tool('patch', { patchText: '…' }, { status: 'running' })
    expect(card(request, part)).toMatchObject({
      calls: [
        { name: 'Edit', subject: 'a.txt', lines: { added: 1, removed: 1 } },
        { name: 'Write', subject: 'b.txt', parts: [{ kind: 'code', text: 'x' }] },
      ],
      always: { these: ['Edit'], session: false },
    })
    // The window has no use for the same once more.
    expect(ask(request, part).input).not.toHaveProperty('about.diff')
  })

  it('is to reach a folder outside the project, with the call that needs it', () => {
    const request = { action: 'external_directory', resources: ['/etc/*'], save: ['/etc/*'] }
    expect(
      card(request, tool('read', { path: '/etc/hosts' }, { status: 'running' })),
    ).toMatchObject({
      calls: [
        { name: 'External directory', subject: '/etc/*' },
        { name: 'Read', subject: '/etc/hosts' },
      ],
      always: { these: ['/etc/*'] },
    })
    expect(card(request, null).calls).toHaveLength(1)
  })

  it('is to use any other tool, by what is known of it', () => {
    const part = tool('linear_get_issue', { id: 7 }, { status: 'running' })
    const request = { action: 'linear_get_issue', resources: ['*'], save: ['*'] }
    expect(card(request, part)).toMatchObject({
      calls: [{ name: 'linear_get_issue', parts: [{ kind: 'input', input: { id: 7 } }] }],
      always: { these: ['linear_get_issue'] },
    })
    // Also what OpenCode says of it, and tells the user.
    const publish = {
      action: 'artifact_publish',
      resources: ['*'],
      metadata: { title: 'Report', visibility: 'public' },
      message: 'It is for all to see.',
    }
    expect(card(publish, tool('artifact_publish', { path: 'a.html' }))).toMatchObject({
      calls: [
        {
          subject: 'Report',
          parts: [
            { kind: 'prose', text: 'It is for all to see.' },
            {
              kind: 'input',
              input: { title: 'Report', visibility: 'public', path: 'a.html' },
            },
          ],
        },
      ],
      always: null,
    })
    expect(card({ action: 'webfetch', resources: ['https://hoot.dev'] }, null).calls).toMatchObject(
      [{ name: 'WebFetch', subject: 'https://hoot.dev' }],
    )
  })

  it('is questions, whose answers go by the keys of their form', () => {
    const form = {
      metadata: { kind: 'question' },
      fields: [
        {
          key: 'q0',
          type: 'string',
          title: 'Color',
          description: 'Which color?',
          options: [option('Red'), option('Blue')],
        },
        {
          key: 'q1',
          type: 'multiselect',
          title: 'Sizes',
          description: 'Which sizes?',
          options: [option('S'), option('M, tall'), option('L')],
        },
      ],
    }
    const asked: ChatViewAsk = { id: 1, agent: null, ...openCodeQuestions(form)! }
    expect(openCodeAskCard(asked)).toMatchObject({
      kind: 'questions',
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          options: [{ label: 'Red', description: 'Red!', preview: null }, {}],
          several: false,
        },
        { question: 'Which sizes?', several: true },
      ],
    })
    const answers = (color: string, sizes: string) =>
      openCodeAnswers(asked, { 'Which color?': color, 'Which sizes?': sizes })
    expect(answers('Red', 'S')).toEqual({ q0: 'Red', q1: ['S'] })
    expect(answers('My own', 'M, tall, L')).toEqual({ q0: 'My own', q1: ['M, tall', 'L'] })
    // One without an answer is not among them.
    expect(answers('', 'S, some, others')).toEqual({ q1: ['S', 'some, others'] })
    // Any other form is the terminal's to answer.
    expect(openCodeQuestions({ ...form, metadata: { kind: 'websearch.provider' } })).toBeNull()
  })
})

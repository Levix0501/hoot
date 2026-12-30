import { describe, expect, it } from 'vitest'
import type { ChatViewRow, ChatViewToolResult, ToolCall } from './chat-view'
import { piItems, piMessageText } from './pi-conversation'

const skill = (name: string, after = '') =>
  [
    `<skill name="${name}" location="/me/skills/${name}/SKILL.md">`,
    `References are relative to /me/skills/${name}.`,
    '',
    '# How to',
    '</skill>',
  ].join('\n') + after

describe('a message', () => {
  it('names its pictures after its text, without what Pi tells the model of them', () => {
    expect(piMessageText('<file name="/me/a shot.png"></file>\nLook at this')).toBe(
      'Look at this @"/me/a shot.png"',
    )
    const original =
      '[Image: original 4000x3000, displayed at 2000x1500. Multiply coordinates by 2.00 to map to original image.]'
    // As Pi's command line gives it, which Hoot starts a task's session with.
    expect(
      piMessageText(
        `<file name="/me/a.png">${original}</file>\n<file name="/me/b.webp"></file>\nBoth, please`,
      ),
    ).toBe('Both, please @/me/a.png @/me/b.webp')
    expect(
      piMessageText(
        `<file name="/me/a.gif"></file>\nThis\n\n[Image converted from image/gif to image/png.]\n${original}`,
      ),
    ).toBe('This @/me/a.gif')
    expect(piMessageText('<file name="/me/a.png"></file>\n')).toBe('@/me/a.png')
  })

  it('says of a picture that the model did not get it, and has any other file as it is', () => {
    const omitted = '[Image omitted: could not be resized below the inline image size limit.]'
    expect(piMessageText(`<file name="/me/a.png">${omitted}</file>\nThis`)).toBe(
      `${omitted}\nThis @/me/a.png`,
    )
    const file = '<file name="/me/notes.txt">\nsome notes\n</file>\nSum them up'
    expect(piMessageText(file)).toBe(file)
  })

  it('has a skill it calls by its name, with what was written after that', () => {
    expect(piMessageText(skill('review', '\n\nonly the tests'))).toBe(
      '/skill:review only the tests',
    )
    expect(piMessageText(skill('review'))).toBe('/skill:review')
    // Several that waited, which come as one text.
    expect(piMessageText(`First\n\n${skill('review', '\n\nthis')}\n\nLast`)).toBe(
      'First\n\n/skill:review this\n\nLast',
    )
  })
})

/** The calls of a tool with this input, and with what came of it, if anything. */
function callsOf(
  name: string,
  input: unknown,
  result?: Partial<ChatViewToolResult>,
  busy = true,
): ToolCall[] {
  const rows: ChatViewRow[] = [
    { id: '1', role: 'assistant', text: '', uses: [{ id: 'c1', name, input }] },
    ...(result === undefined
      ? []
      : [
          {
            id: '2',
            role: 'user' as const,
            text: '',
            results: [{ id: 'c1', text: '', isError: false, ...result }],
          },
        ]),
  ]
  const [item] = piItems(rows, busy)
  return item?.kind === 'calls' ? item.calls : []
}

describe('a call', () => {
  it('runs until something came of it, or Pi does nothing any more', () => {
    const input = { command: 'pnpm test' }
    expect(callsOf('bash', input)[0]?.status).toBe('running')
    expect(callsOf('bash', input, undefined, false)[0]?.status).toBe('done')
    expect(callsOf('bash', input, { text: 'ok' })[0]?.status).toBe('done')
    expect(callsOf('bash', input, { text: 'Command aborted', isError: true })[0]?.status).toBe(
      'failed',
    )
  })

  it('has the command of the shell, and what it printed', () => {
    expect(callsOf('bash', { command: 'pnpm test\necho done' }, { text: 'ok\n' })).toEqual([
      {
        id: 'c1',
        name: 'Bash',
        subject: 'pnpm test',
        file: null,
        lines: null,
        status: 'done',
        parts: [
          { kind: 'command', text: 'pnpm test\necho done', language: 'sh' },
          { kind: 'output', text: 'ok', failed: false },
        ],
      },
    ])
    // Pi's own word for nothing.
    expect(callsOf('bash', { command: 'true' }, { text: '(no output)' })[0]?.parts).toHaveLength(1)
    const failed = { text: 'It broke\n\nCommand exited with code 2', isError: true }
    expect(callsOf('bash', { command: 'false' }, failed)[0]).toMatchObject({
      status: 'failed',
      parts: [{}, { kind: 'output', text: 'It broke', failed: true, exit: 2 }],
    })
    expect(callsOf('powershell', { command: 'dir' })[0]).toMatchObject({
      name: 'PowerShell',
      parts: [{ kind: 'command', text: 'dir', language: 'ps1' }],
    })
  })

  it('has the file it is about, which an older conversation names otherwise', () => {
    expect(callsOf('read', { path: 'src/app.ts' }, { text: 'let a' })[0]).toMatchObject({
      name: 'Read',
      subject: 'src/app.ts',
      file: 'src/app.ts',
      parts: [{ kind: 'output', text: 'let a', failed: false }],
    })
    expect(callsOf('read', { file_path: '/w/app.ts' })[0]?.file).toBe('/w/app.ts')
    expect(callsOf('ls', {})[0]).toMatchObject({ name: 'List', subject: '.', file: null })
    expect(callsOf('ls', { path: 'src' })[0]).toMatchObject({ subject: 'src', file: 'src' })
    expect(callsOf('find', { pattern: '*.ts', path: 'src' })[0]).toMatchObject({
      name: 'Find',
      subject: '*.ts',
    })
    expect(callsOf('grep', { pattern: 'TODO' })[0]).toMatchObject({ name: 'Grep', subject: 'TODO' })
  })

  it('has the lines of a file that was read, and not where Pi says it goes on', () => {
    for (const note of [
      '[Showing lines 1-1 of 9. Use offset=2 to continue.]',
      '[Showing lines 1-1 of 9 (50.0KB limit). Use offset=2 to continue.]',
      '[8 more lines in file. Use offset=2 to continue.]',
    ]) {
      const [read] = callsOf('read', { path: 'a.ts' }, { text: `let a\n\n${note}` })
      expect(read!.parts).toEqual([{ kind: 'output', text: 'let a', failed: false }])
    }
  })

  it('has the pictures that came of it, and not what Pi says of one it read', () => {
    const text = 'Read image file [image/png]'
    expect(callsOf('read', { path: 'a.png' }, { text, pictures: 1 })[0]).toMatchObject({
      name: 'Read',
      file: 'a.png',
      pictures: 1,
      parts: [],
    })
    expect(callsOf('mcp__shots__both', {}, { text: 'Here.', pictures: 2 })[0]).toMatchObject({
      pictures: 2,
      parts: [{ kind: 'output', text: 'Here.', failed: false }],
    })
  })

  it('has what an edit did to a file, by the patch Pi made of it', () => {
    const patch = '--- a.ts\n+++ a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+and a half\n three\n'
    const input = { path: 'a.ts', edits: [{ oldText: 'two', newText: 'TWO\nand a half' }] }
    expect(
      callsOf('edit', input, { text: 'Successfully replaced 1 block', result: { patch } }),
    ).toEqual([
      {
        id: 'c1',
        name: 'Edit',
        subject: 'a.ts',
        file: 'a.ts',
        lines: { added: 2, removed: 1 },
        status: 'done',
        parts: [
          {
            kind: 'patch',
            patch:
              '--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+and a half\n three\n',
          },
        ],
      },
    ])
  })

  it('has what an edit is to do while it runs, and where it failed', () => {
    const edits = [
      { oldText: 'one', newText: '1' },
      { oldText: 'two', newText: '2' },
    ]
    const parts = [
      { kind: 'edit', name: 'a.ts', before: 'one', after: '1' },
      { kind: 'edit', name: 'a.ts', before: 'two', after: '2' },
    ]
    expect(callsOf('edit', { path: 'a.ts', edits })[0]).toMatchObject({ lines: null, parts })
    expect(callsOf('edit', { path: 'a.ts', edits }, { text: 'Not found.', isError: true })).toEqual(
      [
        expect.objectContaining({
          status: 'failed',
          parts: [...parts, { kind: 'output', text: 'Not found.', failed: true }],
        }),
      ],
    )
    // As some models give a single one.
    for (const one of [{ edits: edits[0] }, edits[0]]) {
      expect(callsOf('edit', { path: 'a.ts', ...one })[0]?.parts).toEqual([parts[0]])
    }
  })

  it('has what was written to a file, which is new where the extension saw that it is', () => {
    const input = { path: 'new.ts', content: 'let a\n' }
    const parts = [{ kind: 'code', text: 'let a\n', name: 'new.ts' }]
    const text = 'Successfully wrote to new.ts'
    expect(callsOf('write', input, { text, result: { newFiles: ['c1'] } })[0]).toMatchObject({
      name: 'Write',
      subject: 'new.ts',
      file: 'new.ts',
      lines: { added: 1, removed: 0 },
      parts,
    })
    // Pi itself does not tell, so that none of its lines count as added.
    expect(callsOf('write', input, { text })[0]).toMatchObject({ name: 'Edit', lines: null, parts })
    expect(callsOf('write', input)[0]).toMatchObject({ name: 'Write', lines: null, parts })
    expect(callsOf('write', input, { text: 'EACCES', isError: true })[0]?.parts).toHaveLength(2)
  })

  it('has the calls a script made after the script', () => {
    const calls = [
      { id: 'c1/1', name: 'read', arguments: { path: 'a.ts' }, status: 'ok' },
      {
        id: 'c1/2',
        name: 'bash',
        arguments: { command: 'false' },
        status: 'error',
        error: 'exit 1',
      },
      // Too long for Pi to record.
      { id: 'c1/3', name: 'write', argumentsBytes: 90_000, status: 'unfinished' },
      { id: 'c1/4', name: 'write', arguments: { path: 'b.ts', content: 'let b' }, status: 'ok' },
    ]
    const result = { calls, newFiles: ['c1/4'] }
    const code = 'await tools.read({ path: "a.ts" })'
    const [script, ...made] = callsOf('codemode', { code }, { text: 'done', result })
    expect(script).toMatchObject({
      name: 'Script',
      subject: code,
      parts: [
        { kind: 'code', text: code, name: 'script.js' },
        { kind: 'output', text: 'done', failed: false },
      ],
    })
    expect(made).toMatchObject([
      { id: 'c1/1', name: 'Read', subject: 'a.ts', status: 'done', parts: [] },
      {
        id: 'c1/2',
        name: 'Bash',
        status: 'failed',
        parts: [
          { kind: 'command', text: 'false', language: 'sh' },
          { kind: 'output', text: 'exit 1', failed: true },
        ],
      },
      { id: 'c1/3', name: 'Write', subject: '', status: 'done', lines: null, parts: [] },
      { id: 'c1/4', name: 'Write', subject: 'b.ts', lines: { added: 1, removed: 0 } },
    ])
  })

  it('has what any other tool was given, and names the server of one that has one', () => {
    expect(callsOf('mcp__github__get_issue', { title: 'Bug' }, { text: 'open' })[0]).toMatchObject({
      name: 'github: get_issue',
      subject: 'Bug',
      parts: [
        { kind: 'input', input: { title: 'Bug' } },
        { kind: 'output', text: 'open', failed: false },
      ],
    })
    expect(callsOf('todo', {}, { text: 'empty' })[0]?.parts).toHaveLength(1)
  })
})

it('has when a call began, and was done, where it is known that it did', () => {
  const rows = [[10, 90], [], [undefined, 90]].flatMap(([began, ended], at): ChatViewRow[] => {
    const id = `c${at}`
    return [
      { id: `${id}/1`, role: 'assistant', text: '', uses: [{ id, name: 'ls', input: {}, began }] },
      { id: `${id}/2`, role: 'user', text: '', results: [{ id, text: '', isError: false, ended }] },
    ]
  })
  const calls = piItems(rows, false).flatMap((item) => (item.kind === 'calls' ? item.calls : []))
  expect(calls.map(({ began, ended }) => [began, ended])).toEqual([
    [10, 90],
    [undefined, undefined],
    [undefined, undefined],
  ])
})

it('has what the user and Pi wrote around the calls', () => {
  const items = piItems(
    [
      { id: '1', role: 'user', text: '<file name="/me/a.png"></file>\nLook' },
      { id: '2', role: 'assistant', text: 'I look.', uses: [{ id: 'c1', name: 'ls', input: {} }] },
      { id: '3', role: 'user', text: '', results: [{ id: 'c1', text: 'a.ts', isError: false }] },
      { id: '4', role: 'compacted', text: 'What came before.' },
      { id: '5', role: 'stopped', text: '' },
    ],
    false,
  )
  expect(items).toMatchObject([
    { kind: 'message', id: '1', text: 'Look @/me/a.png' },
    { kind: 'prose', id: '2', text: 'I look.' },
    { kind: 'calls', calls: [{ name: 'List', status: 'done' }] },
    { kind: 'compacted', summary: 'What came before.' },
    { kind: 'stopped' },
  ])
})

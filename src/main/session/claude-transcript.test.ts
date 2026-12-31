import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatViewRow } from '../../shared/chat-view'
import { claudeItems } from '../../shared/claude-conversation'
import { removeTestFolder, thoughtSignature } from '../test-support'
import { ClaudeTranscript } from './claude-transcript'

const START = Date.parse('2026-12-30T08:00:00.000Z')
/** What a line has that was written so many seconds after the start. */
const at = (seconds: number) => ({ timestamp: new Date(START + seconds * 1000).toISOString() })

const user = (uuid: string, seconds: number, content: unknown, more: object = {}) => ({
  type: 'user',
  uuid,
  message: { role: 'user', content },
  ...at(seconds),
  ...more,
})
const claude = (uuid: string, seconds: number, block: object, more: object = {}) => ({
  type: 'assistant',
  uuid,
  message: { role: 'assistant', content: [block] },
  ...at(seconds),
  ...more,
})
const thinks = (
  uuid: string,
  seconds: number,
  thinking: string,
  kind: 'thinking' | 'narration' = 'thinking',
) =>
  claude(
    uuid,
    seconds,
    { type: 'thinking', thinking, signature: thoughtSignature(kind) },
    { thinkingDurationMs: 100 },
  )
const calls = (uuid: string, seconds: number, id: string, writtenMs: number) =>
  claude(uuid, seconds, { type: 'tool_use', id }, { toolInputStreamMs: writtenMs })
const runs = (id: string, seconds: number) => ({
  type: 'call-started',
  toolUseId: id,
  ...at(seconds),
})
const gives = (uuid: string, seconds: number, id: string, source?: string) =>
  user(uuid, seconds, [{ type: 'tool_result', tool_use_id: id, content: 'done' }], {
    ...(source && { permissionDecision: { decision: 'accept', source } }),
  })
const told = (uuid: string, seconds: number, commandMode: string, prompt: string) => ({
  type: 'attachment',
  uuid,
  attachment: { type: 'queued_command', commandMode, prompt },
  rendered: [{ content: `<system-reminder>\n${prompt}\n</system-reminder>` }],
  ...at(seconds),
})
const system = (uuid: string, seconds: number, subtype: string, more: object) => ({
  type: 'system',
  uuid,
  subtype,
  ...at(seconds),
  ...more,
})

/** Rows as Claude Code lists them once a session goes on with their conversation. */
const says = (id: string, role: 'user' | 'assistant', text: string): ChatViewRow => ({
  id,
  role,
  text,
})
const uses = (id: string, ...made: string[]): ChatViewRow => ({
  ...says(id, 'assistant', ''),
  uses: made.map((use) => ({ id: use, name: 'Bash', input: {} })),
})
const got = (id: string, use: string): ChatViewRow => ({
  ...says(id, 'user', ''),
  results: [{ id: use, text: 'done', isError: false }],
})

let folder: string
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-transcript-'))
})
afterEach(() => removeTestFolder(folder))

/** The rows as they are told, with a transcript of these lines. */
async function completed(lines: readonly object[], rows: readonly ChatViewRow[], end = '\n') {
  const file = path.join(folder, 'conversation.jsonl')
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n') + end)
  return (await ClaudeTranscript.read(file, rows)).complete(rows)
}

/** When each call of some rows began, and was done, in seconds after the start. */
const timesIn = (rows: readonly ChatViewRow[]) =>
  Object.fromEntries(
    rows
      .flatMap((row) => row.uses ?? [])
      .map(({ id, began, ended }) => [
        id,
        [began, ended].map((time) => time && (time - START) / 1000),
      ]),
  )

const compactSummary = (label: string) =>
  `This session is being continued from a previous conversation that ran out of context.\n\nSummary:\n${label}`

describe('what a conversation has from before its session went on with it', () => {
  it('has when each call began and was done, but not how long the user took to allow one', async () => {
    const rows = await completed(
      [
        user('u1', 0, 'Run them'),
        calls('a1', 5, 'written', 2_000),
        calls('a2', 6, 'asked', 1_000),
        calls('a3', 7, 'edit', 1_000),
        calls('a4', 8, 'refused', 1_000),
        runs('written', 5.1),
        gives('r1', 9, 'written', 'config'),
        runs('asked', 60),
        gives('r2', 64, 'asked', 'user_temporary'),
        gives('r3', 90, 'edit', 'user_temporary'),
        gives('r4', 91, 'refused'),
        calls('a5', 95, 'stopped', 1_000),
      ],
      [
        says('u1', 'user', 'Run them'),
        ...['written', 'asked', 'edit', 'refused'].map((id, index) => uses(`a${index + 1}`, id)),
        ...['written', 'asked', 'edit', 'refused'].map((id, index) => got(`r${index + 1}`, id)),
        uses('a5', 'stopped'),
      ],
    )
    const unknown = [undefined, undefined]
    expect(timesIn(rows)).toEqual({
      written: [3, 9],
      asked: [60, 64],
      edit: unknown,
      refused: unknown,
      stopped: unknown,
    })
    const [steps] = claudeItems(rows, false).filter((item) => item.kind === 'calls')
    expect(steps?.calls[0]).toMatchObject({ began: START + 3_000, ended: START + 9_000 })
  })

  it('has what was thought, read during a turn, printed and noted, and how long each turn took', async () => {
    const rows = await completed(
      [
        user('u0', 0, 'Before'),
        system('n0', 1, 'informational', { content: 'Of what is not told' }),
        user('u1', 2, 'Go'),
        thinks('t1', 8, 'So it is.'),
        thinks('t2', 9, ''),
        told('q1', 10, 'prompt', 'And this'),
        told('q2', 11, 'task-notification', '<task-notification>Over</task-notification>'),
        user('m1', 12, 'For the model', { isMeta: true }),
        claude('s1', 12, { type: 'text', text: 'Of a subagent' }, { isSidechain: true }),
        claude('a1', 13, { type: 'text', text: 'Done.' }),
        system('d1', 14, 'turn_duration', { durationMs: 12_000 }),
        system('c1', 20, 'local_command', { content: '<command-name>/cost</command-name>' }),
        user('u2', 30, 'Bye'),
        claude('a2', 30.5, { type: 'text', text: 'Bye.' }),
        system('d2', 30.5, 'turn_duration', { durationMs: 500 }),
      ],
      [
        says('u1', 'user', 'Go'),
        says('t1', 'assistant', ''),
        says('t2', 'assistant', ''),
        says('a1', 'assistant', 'Done.'),
        says('u2', 'user', 'Bye'),
        says('a2', 'assistant', 'Bye.'),
      ],
    )
    expect(claudeItems(rows, false)).toMatchObject([
      { kind: 'message', text: 'Go' },
      { kind: 'thought', text: 'So it is.', began: START + 2_000, ended: START + 8_000 },
      { kind: 'message', text: 'And this' },
      { kind: 'prose', text: 'Done.' },
      { kind: 'ended', took: 12_000 },
      { kind: 'message', text: '/cost' },
      { kind: 'message', text: 'Bye' },
      { kind: 'prose', text: 'Bye.' },
    ])
  })

  it('has how long the model thought since it was asked, as the terminal says it', async () => {
    const rows = await completed(
      [
        user('u1', 0, 'Go'),
        user('m1', 1, 'For the model', { isMeta: true }),
        thinks('t1', 4, 'Let me look.'),
        thinks('t2', 6, 'At the tests.'),
        calls('a1', 7, 'call', 500),
        gives('r1', 9, 'call', 'config'),
        // Of this one it does not tell, so it is part of the next.
        thinks('t3', 12, ''),
        thinks('t4', 15, 'So it is.'),
      ],
      [
        says('t1', 'assistant', ''),
        says('t2', 'assistant', ''),
        uses('a1', 'call'),
        got('r1', 'call'),
        says('t3', 'assistant', ''),
        says('t4', 'assistant', ''),
      ],
    )
    const thoughts = rows.filter(({ role }) => role === 'thought')
    expect(thoughts).toMatchObject([
      { text: 'Let me look.', began: START + 1_000, ended: START + 4_000 },
      { text: 'At the tests.', began: START + 4_000, ended: START + 6_000 },
      { text: 'So it is.', began: START + 9_000, ended: START + 15_000 },
    ])
  })

  it('has a note the model wrote to the user between its calls as its words, not as a thought', async () => {
    const rows = await completed(
      [
        user('u1', 0, 'Go'),
        thinks('t1', 4, 'Let me look.'),
        thinks('n1', 4, 'It is all in price.ts.', 'narration'),
        calls('a1', 5, 'call', 500),
      ],
      [
        says('u1', 'user', 'Go'),
        says('t1', 'assistant', ''),
        says('n1', 'assistant', ''),
        uses('a1', 'call'),
      ],
    )
    expect(claudeItems(rows, false)).toMatchObject([
      { kind: 'message', text: 'Go' },
      { kind: 'thought', text: 'Let me look.', began: START, ended: START + 4_000 },
      { kind: 'prose', text: 'It is all in price.ts.' },
      { kind: 'calls' },
    ])
  })

  it('has when each message was sent, but nothing of how the conversation went back', async () => {
    const rows = await completed(
      [
        user('u1', 0, 'Go'),
        told('q1', 2, 'prompt', 'And this'),
        calls('a1', 5, 'call', 1_000),
        gives('r1', 9, 'call', 'config'),
        system('c1', 20, 'local_command', { content: '<command-name>/cost</command-name>' }),
        system('n1', 21, 'informational', { content: 'hoot-chat: rewound the conversation' }),
        user('u2', 30, 'Bye'),
      ],
      [
        says('u1', 'user', 'Go'),
        uses('a1', 'call'),
        got('r1', 'call'),
        { ...says('u2', 'user', 'Bye'), at: START + 29_000 },
      ],
    )
    expect(rows.map(({ id, at: sent }) => [id, sent && (sent - START) / 1000])).toEqual([
      ['u1', 0],
      ['q1', 2],
      ['a1', undefined],
      ['r1', undefined],
      ['c1', 20],
      // As the plugin tells it.
      ['u2', 29],
    ])
  })

  it('has what the plugin knows itself as that tells it, and only once', async () => {
    const lines = [
      user('u1', 0, 'Go'),
      told('q1', 2, 'prompt', 'And this'),
      calls('a1', 5, 'call', 1_000),
      gives('r1', 9, 'call', 'config'),
    ]
    const file = path.join(folder, 'conversation.jsonl')
    fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n'))
    const first = [says('u1', 'user', 'Go')]
    const known = { id: 'call', name: 'Bash', input: {}, began: 7 }
    const next = [says('q1', 'user', 'And this'), { ...says('a1', 'assistant', ''), uses: [known] }]
    const transcript = await ClaudeTranscript.read(file, [...first, ...next])
    expect(transcript.complete([...first, ...next]).map(({ id }) => id)).toEqual(['u1', 'q1', 'a1'])
    // In two parts, of which the second begins with the row.
    const parts = [first, next].map((rows) => transcript.complete(rows))
    expect(parts.map((rows) => rows.map(({ id }) => id))).toEqual([['u1', 'q1'], ['a1']])
    expect(parts[1]?.[0]?.uses?.[0]?.began).toBe(7)
  })

  it('is read however long its lines are, and with the last still being written', async () => {
    const long = 'x'.repeat(6 * 1024 * 1024)
    const rows = await completed(
      [
        user('u1', 0, 'Go'),
        calls('a1', 5, 'call', 1_000),
        user('r1', 9, [{ type: 'tool_result', tool_use_id: 'call', content: long }], {
          permissionDecision: { source: 'config' },
        }),
        user('u2', 20, long),
      ],
      [says('u1', 'user', 'Go'), uses('a1', 'call'), got('r1', 'call'), says('u2', 'user', long)],
      '\n{"type":"assistant","uuid":"a',
    )
    expect(timesIn(rows)).toEqual({ call: [4, 9] })
  })

  it('has nothing more where there is no transcript', async () => {
    const rows = [says('u1', 'user', 'Go'), uses('a1', 'call')]
    const transcript = await ClaudeTranscript.read(path.join(folder, 'none.jsonl'), rows)
    expect(transcript.complete(rows)).toEqual(rows)
  })

  it('places a compact summary after the rows Claude Code preserved from before it', async () => {
    const summaryText = compactSummary('So far.')
    const boundary = (
      uuid: string,
      seconds: number,
      anchorUuid: string,
      headUuid: string,
      tailUuid: string,
    ) =>
      system(uuid, seconds, 'compact_boundary', {
        logicalParentUuid: tailUuid,
        compactMetadata: { preservedSegment: { headUuid, anchorUuid, tailUuid } },
      })
    const rows = await completed(
      [
        user('u1', 0, 'Check status'),
        calls('c1', 2, 'call-1', 500),
        gives('r1', 5, 'call-1', 'config'),
        thinks('t2', 8, 'Answer in Chinese.'),
        claude('a1', 10, { type: 'text', text: 'All committed.' }),
        system('d1', 10.5, 'turn_duration', { durationMs: 10_500 }),
        boundary('b1', 30, 's1', 't2', 'd1'),
        user('s1', 30, summaryText, { isCompactSummary: true }),
        user('u2', 40, 'Next question'),
      ],
      // Claude Code lists preserved rows (t2, a1) after the compact summary (s1).
      [
        says('u1', 'user', 'Check status'),
        uses('c1', 'call-1'),
        got('r1', 'call-1'),
        says('s1', 'user', summaryText),
        says('t2', 'assistant', ''),
        says('a1', 'assistant', 'All committed.'),
        says('u2', 'user', 'Next question'),
      ],
    )
    expect(claudeItems(rows, false)).toMatchObject([
      { kind: 'message', text: 'Check status' },
      { kind: 'calls' },
      { kind: 'thought', text: 'Answer in Chinese.', began: START + 5_000, ended: START + 8_000 },
      { kind: 'prose', text: 'All committed.' },
      { kind: 'ended', took: 10_500 },
      { kind: 'compacted', summary: 'So far.' },
      { kind: 'message', text: 'Next question' },
    ])
  })

  it('places back-to-back and live-thought preserved compactions in chronological order', async () => {
    const boundary = (uuid: string, seconds: number, anchorUuid: string) =>
      system(uuid, seconds, 'compact_boundary', {
        compactMetadata: { preservedMessages: { anchorUuid, uuids: ['t1', 'a1'] } },
      })
    const rows = await completed(
      [
        user('u1', 0, 'Go'),
        thinks('t1', 3, 'Thinking.'),
        claude('a1', 5, { type: 'text', text: 'Done.' }),
        system('d1', 5.2, 'turn_duration', { durationMs: 5_200 }),
        boundary('b1', 20, 's1'),
        user('s1', 20, compactSummary('First')),
        boundary('b2', 30, 's2'),
        user('s2', 30, compactSummary('Second'), { isCompactSummary: true }),
      ],
      // Live plugin replaced `t1` with a synthetic thought id, and both summaries precede it.
      [
        says('u1', 'user', 'Go'),
        says('s1', 'user', compactSummary('First')),
        says('s2', 'user', compactSummary('Second')),
        { id: 'thought:1', role: 'thought', text: 'Thinking.', began: START, ended: START + 3_000 },
        says('a1', 'assistant', 'Done.'),
      ],
    )
    expect(claudeItems(rows, false)).toMatchObject([
      { kind: 'message', text: 'Go' },
      { kind: 'thought', text: 'Thinking.' },
      { kind: 'prose', text: 'Done.' },
      { kind: 'ended', took: 5_200 },
      { kind: 'compacted', summary: 'First' },
      { kind: 'compacted', summary: 'Second' },
    ])
  })
})

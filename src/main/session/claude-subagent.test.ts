import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { claudeSubagentsDir, readClaudeSubagent } from './claude-subagent'

const temps: string[] = []

async function makeTempSession(): Promise<{ transcript: string; subagents: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-subagent-test-'))
  temps.push(dir)
  const transcript = path.join(dir, 'session-1.jsonl')
  const subagents = claudeSubagentsDir(transcript)
  await fs.mkdir(subagents, { recursive: true })
  return { transcript, subagents }
}

afterEach(async () => {
  while (temps.length > 0) {
    await fs.rm(temps.pop()!, { recursive: true, force: true })
  }
})

describe('readClaudeSubagent', () => {
  it('reads a subagent transcript by agentId, skips the initial prompt, and pairs tool calls', async () => {
    const { transcript, subagents } = await makeTempSession()
    await fs.writeFile(
      path.join(subagents, 'agent-a123.meta.json'),
      JSON.stringify({
        agentType: 'Explore',
        toolUseId: 'toolu_parent',
        pickedEffortModel: 'claude-haiku-4-5-20251001',
        finished: true,
      }),
    )
    const lines = [
      {
        type: 'user',
        uuid: 'u0',
        timestamp: '2026-12-31T10:00:00.000Z',
        message: { role: 'user', content: 'Find every ProductImage usage.' },
      },
      {
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2026-12-31T10:00:02.000Z',
        message: {
          role: 'assistant',
          model: 'claude-haiku-4-5-20251001',
          content: [{ type: 'thinking', thinking: 'Searching catalog components.' }],
        },
      },
      {
        type: 'assistant',
        uuid: 'a2',
        timestamp: '2026-12-31T10:00:03.000Z',
        toolInputStreamMs: 200,
        message: {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'tu_1', name: 'Grep', input: { pattern: 'ProductImage' } },
          ],
        },
      },
      {
        type: 'user',
        uuid: 'u1',
        timestamp: '2026-12-31T10:00:04.000Z',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'tu_1', content: 'src/catalog/grid.tsx:11' },
          ],
        },
      },
      {
        type: 'assistant',
        uuid: 'a3',
        timestamp: '2026-12-31T10:00:05.000Z',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Found 1 match in `src/catalog/grid.tsx`.' }],
        },
      },
    ]
    await fs.writeFile(
      path.join(subagents, 'agent-a123.jsonl'),
      lines.map((line) => JSON.stringify(line)).join('\n'),
    )

    const result = await readClaudeSubagent(transcript, {
      toolUseId: 'toolu_parent',
      agentId: 'a123',
    })
    expect(result).not.toBeNull()
    expect(result!.type).toBe('Explore')
    expect(result!.model).toBe('claude-haiku-4-5-20251001')
    expect(result!.running).toBe(false)
    expect(result!.toolCalls).toBe(1)
    expect(result!.began).toBe(Date.parse('2026-12-31T10:00:00.000Z'))
    expect(result!.ended).toBe(Date.parse('2026-12-31T10:00:05.000Z'))
    expect(
      result!.rows.map((r) => [r.role, r.text, r.uses?.[0]?.name, r.results?.[0]?.id]),
    ).toEqual([
      ['thought', 'Searching catalog components.', undefined, undefined],
      ['assistant', '', 'Grep', undefined],
      ['user', '', undefined, 'tu_1'],
      ['assistant', 'Found 1 match in `src/catalog/grid.tsx`.', undefined, undefined],
    ])
  })

  it('locates a fork subagent by toolUseId, strips fork boilerplate, and reports running state', async () => {
    const { transcript, subagents } = await makeTempSession()
    await fs.writeFile(
      path.join(subagents, 'agent-f99.meta.json'),
      JSON.stringify({
        agentType: 'fork',
        isFork: true,
        toolUseId: 'toolu_fork_1',
        model: 'inherit',
        finished: false,
      }),
    )
    const lines = [
      { type: 'fork-context-ref', agentId: 'f99' },
      {
        type: 'assistant',
        uuid: 'fa0',
        timestamp: '2026-12-31T11:00:00.000Z',
        message: {
          content: [{ type: 'tool_use', id: 'toolu_fork_1', name: 'Agent', input: {} }],
        },
      },
      {
        type: 'user',
        uuid: 'fu0',
        timestamp: '2026-12-31T11:00:00.100Z',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_fork_1', content: 'ok' },
            { type: 'text', text: '<fork-boilerplate>You are a worker</fork-boilerplate>' },
          ],
        },
      },
      {
        type: 'assistant',
        uuid: 'fa1',
        timestamp: '2026-12-31T11:00:01.000Z',
        requestedModel: 'claude-opus-5-6',
        message: {
          content: [
            { type: 'tool_use', id: 'tu_sh', name: 'Bash', input: { command: 'pnpm test' } },
          ],
        },
      },
    ]
    await fs.writeFile(
      path.join(subagents, 'agent-f99.jsonl'),
      lines.map((line) => JSON.stringify(line)).join('\n'),
    )

    const result = await readClaudeSubagent(transcript, { toolUseId: 'toolu_fork_1' })
    expect(result).not.toBeNull()
    expect(result!.running).toBe(true)
    expect(result!.ended).toBeUndefined()
    expect(result!.model).toBe('claude-opus-5-6')
    expect(result!.type).toBe('fork')
    expect(result!.toolCalls).toBe(1)
    expect(result!.rows).toHaveLength(1)
    expect(result!.rows[0]!.uses?.[0]?.name).toBe('Bash')
  })

  it('prefers the subagent assistant model over the parent pickedEffortModel in meta', async () => {
    const { transcript, subagents } = await makeTempSession()
    await fs.writeFile(
      path.join(subagents, 'agent-m1.meta.json'),
      JSON.stringify({
        agentType: 'Explore',
        toolUseId: 'toolu_m1',
        model: 'sonnet',
        pickedEffortModel: 'claude-opus-5-6',
        finished: true,
      }),
    )
    const lines = [
      {
        type: 'user',
        uuid: 'u0',
        timestamp: '2026-12-31T10:00:00.000Z',
        message: { role: 'user', content: 'Check it' },
      },
      {
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2026-12-31T10:00:02.000Z',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-5-6',
          content: [{ type: 'text', text: 'Done.' }],
        },
      },
    ]
    await fs.writeFile(
      path.join(subagents, 'agent-m1.jsonl'),
      lines.map((line) => JSON.stringify(line)).join('\n'),
    )

    const result = await readClaudeSubagent(transcript, { toolUseId: 'toolu_m1', agentId: 'm1' })
    expect(result?.model).toBe('claude-sonnet-5-6')
  })

  it('rejects unsafe agentId values and falls back cleanly when nothing matches', async () => {
    const { transcript } = await makeTempSession()
    expect(
      await readClaudeSubagent(transcript, { toolUseId: 'missing', agentId: '../secret' }),
    ).toBeNull()
  })
})

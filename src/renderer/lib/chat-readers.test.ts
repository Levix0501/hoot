import { expect, it } from 'vitest'
import type { ChatViewAsk } from '../../shared/chat-view'
import { firstAsks, thoughtItems, writtenItems } from './chat-readers'

const ask = (id: number, tool: string, input: ChatViewAsk['input']) =>
  ({ id, tool, input, agent: null, suggestions: [] }) satisfies ChatViewAsk

it('has what an agent thinks once it tells some of that, and whether it goes on', () => {
  const thought = { id: 't', text: 'Hm.', began: 5 }
  expect(thoughtItems(null)).toEqual([])
  expect(thoughtItems({ ...thought, text: ' ' })).toEqual([])
  expect(thoughtItems(thought)).toEqual([{ kind: 'thought', ...thought, status: 'running' }])
  expect(thoughtItems({ ...thought, ended: 9 })).toEqual([
    { kind: 'thought', ...thought, ended: 9, status: 'done' },
  ])
})

it('has the calls an agent writes as those that run, of which it has yet to write more', () => {
  expect(writtenItems('claude', [])).toEqual([])
  const uses = [
    { id: 'c1', name: 'Read', input: { file_path: '/work/a.ts' }, began: 5 },
    { id: 'c2', name: 'Bash', input: {} },
  ]
  const calls = [
    { id: 'c1', name: 'Read', file: '/work/a.ts', began: 5 },
    { id: 'c2', name: 'Bash', subject: '' },
  ].map((call) => ({ ...call, status: 'running', writing: true }))
  expect(writtenItems('claude', uses)).toMatchObject([{ kind: 'calls', id: 'c1', calls }])
  const plan = { id: 'p', name: 'plan', input: { plan: '# Pl' } }
  expect(writtenItems('codex', [plan])).toEqual([
    { kind: 'plan', id: 'p', text: '# Pl', approved: false, writing: true },
  ])
})

it('has whether to go by a plan apart from what else an agent asks, each the first there is', () => {
  const plans = [1, 3].map((id) => ask(id, 'ExitPlanMode', { plan: `# Plan ${id}` }))
  const others = [2, 4].map((id) => ask(id, 'Bash', { command: 'ls' }))
  expect(firstAsks('claude', [])).toEqual({ plan: null, other: null })
  expect(firstAsks('claude', [others[0]!, plans[0]!, others[1]!, plans[1]!])).toEqual({
    plan: { ask: plans[0], card: expect.objectContaining({ kind: 'plan', plan: '# Plan 1' }) },
    other: { ask: others[0], card: expect.objectContaining({ kind: 'approval' }) },
  })
})

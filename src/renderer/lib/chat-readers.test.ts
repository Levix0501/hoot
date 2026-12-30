import { expect, it } from 'vitest'
import { thoughtItems, writtenItems } from './chat-readers'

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
})

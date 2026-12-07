import { describe, expect, it } from 'vitest'
import type { UsageSample } from '../../shared/usage'
import type { UiSession } from '../store/app-store'
import { formatCpu, formatMemory, formatSystemMemory, totalMemory, usageGroups } from './usage'

const MB = 1_024 ** 2
const GB = 1_024 ** 3

describe('formatMemory', () => {
  it('shows MB below 1000 MB, and GB with a decimal from there', () => {
    expect(formatMemory(0)).toBe('0 MB')
    expect(formatMemory(345.4 * MB)).toBe('345 MB')
    expect(formatMemory(999.4 * MB)).toBe('999 MB')
    // What would round to 1000 MB, and what would take four digits of MB.
    expect(formatMemory(999.6 * MB)).toBe('1.0 GB')
    expect(formatMemory(1_023.4 * MB)).toBe('1.0 GB')
    expect(formatMemory(3.04 * GB)).toBe('3.0 GB')
  })
})

describe('formatCpu', () => {
  it('shows a whole percentage, past 100 for more than a core, and nothing before it is known', () => {
    expect(formatCpu(0.4)).toBe('0%')
    expect(formatCpu(27.5)).toBe('28%')
    expect(formatCpu(180)).toBe('180%')
    expect(formatCpu(null)).toBe('')
  })
})

describe('formatSystemMemory', () => {
  it('shows the memory in use with a decimal, and all of it whole where it is', () => {
    expect(formatSystemMemory({ used: 15.84 * GB, total: 24 * GB })).toBe('15.8 / 24 GB')
    expect(formatSystemMemory({ used: 9.2 * GB, total: 15.7 * GB })).toBe('9.2 / 15.7 GB')
  })
})

const sample = (sessions: UsageSample['sessions']): UsageSample => ({
  sessions,
  app: { cpu: 3, memory: 600 * MB },
  openCode: { cpu: 1, memory: 200 * MB },
  system: { total: 24 * GB, used: 12 * GB },
})

const session = (id: string, projectRoot: string, chatId: string | null = null) =>
  ({ id, projectRoot, chatId }) as UiSession

describe('totalMemory', () => {
  it("adds Hoot's own memory, its OpenCode servers' and its sessions'", () => {
    const usage = sample({ s1: { cpu: null, memory: 300 * MB }, s2: { cpu: 0, memory: 100 * MB } })
    expect(totalMemory(usage)).toBe(1_200 * MB)
    expect(totalMemory({ ...usage, openCode: null })).toBe(1_000 * MB)
  })
})

describe('usageGroups', () => {
  it('lists the running sessions under their projects in the sidebar order, then the chats, the heaviest first', () => {
    const projects = [
      { id: 1, root: '/code/web', name: 'web' },
      { id: 2, root: '/code/api', name: 'api' },
      { id: 3, root: '/code/docs', name: 'docs' },
    ]
    const sessions = [
      session('a1', '/code/api'),
      session('w1', '/code/web'),
      session('w2', '/code/web'),
      session('c1', '/chats/c1', 'chat-1'),
      // Ended, or not looked at yet.
      session('w3', '/code/web'),
      session('d1', '/code/docs'),
    ]
    const usage = sample({
      a1: { cpu: 1, memory: 100 * MB },
      w1: { cpu: 2, memory: 200 * MB },
      w2: { cpu: 3, memory: 300 * MB },
      c1: { cpu: 4, memory: 50 * MB },
    })
    const groups = usageGroups(usage, { projects, sessions }, (entry) => `name of ${entry.id}`)
    expect(
      groups.map((group) => ({
        key: group.key,
        name: group.name,
        rows: group.rows.map((row) => [row.name, row.usage.memory / MB]),
      })),
    ).toEqual([
      {
        key: '/code/web',
        name: 'web',
        rows: [
          ['name of w2', 300],
          ['name of w1', 200],
        ],
      },
      { key: '/code/api', name: 'api', rows: [['name of a1', 100]] },
      { key: 'chats', name: 'Chats', rows: [['name of c1', 50]] },
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { agentFor } from './settings'

const agent = (id: string, isDefault = false) => ({
  id,
  name: id,
  harness: 'Claude Code',
  isDefault,
})

describe('agentFor', () => {
  it('is the one picked, or else the one new sessions start with', () => {
    const agents = [agent('a'), agent('b', true), agent('c')]
    expect(agentFor(agents, 'c')?.id).toBe('c')
    expect(agentFor(agents, null)?.id).toBe('b')
    expect(agentFor(agents, 'gone')?.id).toBe('b')
    expect(agentFor([agent('a'), agent('c')], null)?.id).toBe('a')
    expect(agentFor([], 'a')).toBeUndefined()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentFor, getSettings } from './settings'

const agent = (id: string, isDefault = false) => ({
  id,
  name: id,
  harness: 'Claude Code',
  isDefault,
})

function settingsWith(stored: Record<string, unknown>) {
  vi.stubGlobal('chrome', {
    storage: { local: { get: async () => stored } },
    hoot: { getLanguage: async () => 'zh-CN' },
  })
  return getSettings()
}

describe('getSettings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('are what the user picked', async () => {
    const picked = { target: 'ja', agentId: 'a', selection: false }
    expect(await settingsWith(picked)).toEqual(picked)
  })

  it('go by Hoot until then, with what is selected translated', async () => {
    const unset = { target: 'zh-Hans', agentId: null, selection: true }
    expect(await settingsWith({})).toEqual(unset)
    expect(await settingsWith({ target: 'zh-CN', agentId: 7 })).toEqual(unset)
  })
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

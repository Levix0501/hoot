import { describe, expect, it } from 'vitest'
import { smallModelOf, type SmallModelSource } from './small-models'

const session = (change: Partial<SmallModelSource>): SmallModelSource => ({
  harness: 'codex',
  provider: { own: null },
  model: null,
  modelMap: {},
  leavesRoles: false,
  ...change,
})

describe('smallModelOf', () => {
  it("is Claude Code's Haiku, or what its role is mapped to", () => {
    const claude = session({ harness: 'claude', model: 'opus' })
    expect(smallModelOf({ ...claude, provider: { own: 'claude' } }, [])).toBe('haiku')
    expect(smallModelOf({ ...claude, leavesRoles: true }, ['claude-opus-9'])).toBe('haiku')
    expect(smallModelOf({ ...claude, modelMap: { haiku: 'glm-flash' } }, ['glm-9'])).toBe(
      'glm-flash',
    )
    // Without a role of its own, it goes by the names of the provider's models.
    expect(smallModelOf(claude, ['deepseek-v9-pro', 'deepseek-v9-flash[1m]'])).toBe(
      'deepseek-v9-flash[1m]',
    )
  })

  it('goes by the names of the models, sooner of the same maker', () => {
    const offered = ['google/gemini-9-flash', 'openai/gpt-9', 'openai/gpt-9-mini', 'gpt-9-nano']
    expect(smallModelOf(session({ model: 'openai/gpt-9' }), offered)).toBe('openai/gpt-9-mini')
    expect(smallModelOf(session({ model: 'gpt-9-sol' }), offered)).toBe('gpt-9-nano')
    expect(smallModelOf(session({ model: 'x-ai/grok-9' }), offered)).toBe('google/gemini-9-flash')
    expect(smallModelOf(session({}), offered)).toBe('google/gemini-9-flash')
  })

  it("stays with the session's own where that is a small one", () => {
    expect(smallModelOf(session({ model: 'glm-9-air' }), ['glm-9-flash'])).toBe('glm-9-air')
  })

  it('takes no name for a small one that only has such letters in it', () => {
    const offered = ['MiniMax-M9', 'gemini-9-pro', 'nanobanana', 'fair-9', 'gpt-9']
    expect(smallModelOf(session({ model: 'gpt-9' }), offered)).toBeNull()
  })

  it('takes none of another maker of those an agent comes with', () => {
    const own = session({ harness: 'opencode', provider: { own: 'opencode' }, model: 'zai/glm-9' })
    expect(smallModelOf(own, ['openai/gpt-9-mini'])).toBeNull()
    expect(smallModelOf(own, ['openai/gpt-9-mini', 'zai/glm-9-air'])).toBe('zai/glm-9-air')
    expect(smallModelOf({ ...own, model: null }, ['openai/gpt-9-mini'])).toBeNull()
  })
})

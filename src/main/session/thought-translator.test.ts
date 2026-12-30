import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentState } from '../../shared/agents'
import type { Language } from '../../shared/i18n/languages'
import { ownProvider, type ModelCatalogs, type Provider } from '../../shared/providers'
import type { WriterAgent } from '../issue-chat/writer-agent'
import {
  ThoughtTranslator,
  translationIn,
  translationPrompt,
  type SessionRun,
} from './thought-translator'

const catalogs: ModelCatalogs = {
  openai: [
    { id: 'gpt-9', context: 1_000_000, output: 100_000, efforts: ['low', 'high'] },
    { id: 'gpt-9-mini', context: 400_000, output: 100_000, efforts: ['minimal', 'low'] },
  ],
}

/** A provider of the user's that serves the Responses API, which Codex runs. */
const gateway: Provider = {
  ...ownProvider('codex'),
  id: 'p1',
  name: 'Gateway',
  apiKey: 'sk-gateway',
  urls: { responses: 'https://gateway.example/v1' },
  models: ['gpt-9', 'gpt-9-mini'],
  own: null,
}

const codex: SessionRun = {
  run: { harness: 'codex', model: 'gpt-9', effort: 'high', modelMap: {}, leavesRoles: false },
  provider: gateway,
}

const claude: SessionRun = {
  run: { harness: 'claude', model: 'opus', effort: 'max', modelMap: {}, leavesRoles: false },
  provider: ownProvider('claude'),
}

/** What Hoot knows of Claude Code: its models, and the effort levels of each. */
const claudeState = {
  launchOptions: {
    models: [
      { value: 'opus', label: 'Opus', efforts: ['low', 'max'] },
      { value: 'haiku', label: 'Haiku', efforts: [] },
    ],
  },
} as unknown as AgentState

type Ask = (agent: WriterAgent, text: string, signal: AbortSignal) => Promise<string>

const asked = vi.fn<Ask>(async () => '<translation>先看看。</translation>')

function translator(more: { language?: Language; timeoutMs?: number } = {}): ThoughtTranslator {
  return new ThoughtTranslator({
    ask: asked,
    catalogs: () => catalogs,
    stateOf: (harness) => (harness === 'claude' ? claudeState : undefined),
    language: () => more.language ?? 'zh-CN',
    timeoutMs: more.timeoutMs,
  })
}

/** The models and effort levels asked, in turn. */
const runs = () =>
  asked.mock.calls.map(([agent]) =>
    agent.harness === 'opencode' ? agent.model.id : [agent.agent.model, agent.agent.effort],
  )

afterEach(() => {
  asked.mockClear()
  vi.restoreAllMocks()
})

describe('ThoughtTranslator', () => {
  it('asks the small model of the session for it, in the language of the interface', async () => {
    const translation = await translator().translate(codex, 'Let me look first.')
    expect(translation).toEqual({ text: '先看看。', model: 'gpt-9-mini' })
    expect(runs()).toEqual([['gpt-9-mini', 'minimal']])
    const [agent, text] = asked.mock.calls[0]!
    expect(agent).toMatchObject({ harness: 'codex', agent: { provider: gateway } })
    expect(text).toBe(translationPrompt('Let me look first.', 'zh-CN'))
    expect(text).toContain('into Simplified Chinese')
    expect(text).toContain('<text>\nLet me look first.\n</text>')
  })

  it('asks Haiku for a session of Claude Code, also on a provider of the user', async () => {
    const relay: Provider = { ...gateway, urls: { anthropic: 'https://relay.example' }, models: [] }
    const onRelay = { run: { ...claude.run, leavesRoles: true }, provider: relay }
    for (const session of [claude, onRelay]) {
      expect(await translator().translate(session, 'Hm.')).toEqual({
        text: '先看看。',
        model: 'haiku',
      })
    }
    expect(runs()).toEqual([
      ['haiku', 'low'],
      ['haiku', 'low'],
    ])
    expect(asked.mock.calls[1]![0]).toMatchObject({ agent: { provider: relay, leavesRoles: true } })
  })

  it("asks the session's own model where the small one does not answer, and from then on", async () => {
    const said = vi.spyOn(console, 'error').mockReturnValue()
    const one = translator()
    asked.mockRejectedValueOnce(new Error('model_not_found'))
    expect(await one.translate(codex, 'One.')).toEqual({ text: '先看看。', model: 'gpt-9' })
    expect(await one.translate(codex, 'Two.')).toEqual({ text: '先看看。', model: 'gpt-9' })
    expect(runs()).toEqual([
      ['gpt-9-mini', 'minimal'],
      ['gpt-9', 'low'],
      ['gpt-9', 'low'],
    ])
    expect(said).toHaveBeenCalledExactlyOnceWith(
      'Could not translate with gpt-9-mini:',
      expect.objectContaining({ message: 'model_not_found' }),
    )
  })

  it('goes on with the small model where the other failed too, as without a connection', async () => {
    const one = translator()
    asked.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    await expect(one.translate(codex, 'One.')).rejects.toThrow('offline')
    expect(await one.translate(codex, 'Two.')).toMatchObject({ model: 'gpt-9-mini' })
  })

  it('takes no empty answer', async () => {
    asked.mockResolvedValueOnce('<translation> </translation>').mockResolvedValueOnce('')
    await expect(translator().translate(codex, 'One.')).rejects.toThrow(
      'The model answered with nothing.',
    )
  })

  it('gives up after a while', async () => {
    asked.mockImplementationOnce(
      (_agent, _text, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('The question was stopped.')))
        }),
    )
    await expect(translator({ timeoutMs: 20 }).translate(codex, 'One.')).rejects.toThrow(
      'The model could not answer.',
    )
    expect(asked).toHaveBeenCalledTimes(1)
  })
})

describe('translationIn', () => {
  it('is what stands between the tags, or all of an answer without them', () => {
    expect(translationIn('Sure!\n<translation>\n**先看看**\n\n再改。\n</translation>')).toBe(
      '**先看看**\n\n再改。',
    )
    expect(translationIn('<translation>先看')).toBe('先看')
    expect(translationIn(' 先看看。\n')).toBe('先看看。')
    expect(translationIn('<translation></translation>')).toBe('')
  })
})

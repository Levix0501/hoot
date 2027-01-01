import { describe, expect, it, vi } from 'vitest'
import {
  grokModelsOf,
  readGrokLaunchOptions,
  withoutGrokUpdates,
  withGrokConfig,
  type GrokProbe,
  type GrokProbeConnection,
  type GrokProbeSpec,
} from './grok'

describe('withGrokConfig', () => {
  it('merges its sections into what GROK_CONFIG holds, one level deep, keeping the rest', () => {
    const env = {
      GROK_CONFIG: JSON.stringify({
        cli: { auto_update: true, theme: 'dark' },
        models: { default: 'grok-4' },
      }),
    }
    const merged = withGrokConfig(env, { cli: { auto_update: false }, skills: { paths: ['/a'] } })
    expect(JSON.parse(merged.GROK_CONFIG!)).toEqual({
      cli: { auto_update: false, theme: 'dark' },
      models: { default: 'grok-4' },
      skills: { paths: ['/a'] },
    })
    // The environment given is left as it was.
    expect(JSON.parse(env.GROK_CONFIG).cli.auto_update).toBe(true)
  })

  it('replaces GROK_CONFIG that is no JSON, and sets it where there is none', () => {
    expect(JSON.parse(withoutGrokUpdates({ GROK_CONFIG: 'not json' }).GROK_CONFIG)).toEqual({
      cli: { auto_update: false },
    })
    expect(JSON.parse(withoutGrokUpdates({ PATH: '/usr/bin' }).GROK_CONFIG)).toEqual({
      cli: { auto_update: false },
    })
  })
})

describe('grokModelsOf', () => {
  it('reads the models, their effort levels, defaults and context windows', () => {
    const state = grokModelsOf({
      currentModelId: 'grok-4.5',
      availableModels: [
        {
          modelId: 'grok-4.5',
          name: 'Grok 4.5',
          _meta: {
            contextWindow: 256_000,
            reasoningEfforts: ['low', { id: 'high', default: true }, { value: 'xhigh' }, 'bogus'],
          },
        },
        { id: 'grok-code', _meta: { supportsReasoningEffort: true } },
        { modelId: 'grok-4.5', name: 'Duplicate' },
        { value: 'grok-mini', _meta: { totalContextTokens: 128_000 } },
      ],
    })
    expect(state).toEqual({
      models: [
        { value: 'grok-4.5', label: 'Grok 4.5', efforts: ['low', 'high', 'xhigh'] },
        {
          value: 'grok-code',
          label: 'grok-code',
          efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
        { value: 'grok-mini', label: 'grok-mini', efforts: [] },
      ],
      currentModelId: 'grok-4.5',
      defaultEfforts: ['low', 'high', 'xhigh'],
      defaultEffort: 'high',
      contextWindows: { 'grok-4.5': 256_000, 'grok-mini': 128_000 },
    })
  })

  it('takes `models` where there are no `availableModels`, and nothing from nothing', () => {
    expect(
      grokModelsOf({
        models: [{ id: 'grok-4', label: 'Grok 4', supportsReasoningEffort: true }],
        current_model_id: 'grok-4',
      }),
    ).toMatchObject({
      models: [{ value: 'grok-4', label: 'Grok 4' }],
      currentModelId: 'grok-4',
      defaultEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    })
    expect(grokModelsOf(undefined)).toEqual({
      models: [],
      currentModelId: null,
      defaultEfforts: [],
      defaultEffort: null,
      contextWindows: {},
    })
  })

  it('keeps a default effort only where the model offers it', () => {
    const state = grokModelsOf({
      currentModelId: 'm',
      availableModels: [
        {
          modelId: 'm',
          _meta: { reasoningEfforts: [{ id: 'low' }, { id: 'max', default: true }] },
        },
      ],
    })
    expect(state.defaultEfforts).toEqual(['low'])
    expect(state.defaultEffort).toBeNull()
  })

  it('unwraps a result envelope returned by _x.ai/models/list', () => {
    const state = grokModelsOf({
      result: {
        currentModelId: 'grok-4.6',
        availableModels: [
          {
            modelId: 'grok-4.6',
            name: 'Grok 4.6',
            _meta: { reasoningEfforts: ['low', { id: 'medium', default: true }] },
          },
        ],
      },
    })
    expect(state).toMatchObject({
      models: [{ value: 'grok-4.6', label: 'Grok 4.6', efforts: ['low', 'medium'] }],
      currentModelId: 'grok-4.6',
      defaultEfforts: ['low', 'medium'],
      defaultEffort: 'medium',
    })
  })
})

/** A stand-in for a short-lived `grok agent --no-leader stdio` that answers as `handlers` say. */
function fakeProbe(handlers: Record<string, (params: unknown) => unknown>) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const close = vi.fn<() => void>()
  const specs: GrokProbeSpec[] = []
  const connection: GrokProbeConnection = {
    request: async (method, params = {}) => {
      asked.push({ method, params })
      const handler = handlers[method]
      if (handler === undefined) throw new Error(`No ${method}`)
      return handler(params)
    },
    close,
  }
  const probe: GrokProbe = async (spec) => {
    specs.push(spec)
    return connection
  }
  return { probe, asked, close, specs }
}

/** A probe whose Grok Build cannot be started. */
const failingProbe: GrokProbe = async () => {
  throw new Error('spawn grok ENOENT')
}

const MODEL_STATE = {
  currentModelId: 'grok-4.5',
  availableModels: [
    {
      modelId: 'grok-4.5',
      name: 'Grok 4.5',
      _meta: { reasoningEfforts: ['low', { id: 'high', default: true }], contextWindow: 256_000 },
    },
  ],
}

const AUTHED = { methodId: 'cached_token' }

describe('readGrokLaunchOptions', () => {
  it('reads the models from initialize, with its own updater off, and starts no session', async () => {
    const fake = fakeProbe({
      initialize: () => ({ protocolVersion: 1, _meta: { modelState: MODEL_STATE } }),
      '_x.ai/auth/info': () => AUTHED,
    })
    const options = await readGrokLaunchOptions({
      command: '/home/me/.grok/bin/grok',
      env: { PATH: '/usr/bin', HOME: '/home/me' },
      home: '/home/me',
      platform: 'darwin',
      probe: fake.probe,
    })
    expect(options).toEqual({
      models: [{ value: 'grok-4.5', label: 'Grok 4.5', efforts: ['low', 'high'] }],
      defaultEfforts: ['low', 'high'],
      defaultModel: { value: 'grok-4.5', source: 'config.toml' },
      defaultEffort: { value: 'high', source: 'config.toml' },
      signedOut: false,
    })
    expect(fake.specs).toEqual([
      {
        file: '/home/me/.grok/bin/grok',
        args: ['agent', '--no-leader', 'stdio'],
        env: { PATH: '/usr/bin', HOME: '/home/me', GROK_CONFIG: '{"cli":{"auto_update":false}}' },
        cwd: '/home/me',
      },
    ])
    expect(fake.asked.map(({ method }) => method)).toEqual(['initialize', '_x.ai/auth/info'])
    expect(fake.close).toHaveBeenCalled()
  })

  it('says it is signed out when no account and no key are there, even if initialize lists built-in defaults', async () => {
    const fake = fakeProbe({
      initialize: () => ({ protocolVersion: 1, _meta: { modelState: MODEL_STATE } }),
      '_x.ai/auth/info': () => ({ methodId: null }),
    })
    const options = await readGrokLaunchOptions({
      command: '/home/me/.grok/bin/grok',
      env: { PATH: '/usr/bin' },
      home: '/home/me',
      platform: 'darwin',
      probe: fake.probe,
    })
    expect(options).toEqual({
      models: [],
      defaultEfforts: [],
      defaultModel: null,
      defaultEffort: null,
      signedOut: true,
    })
    expect(fake.asked.map(({ method }) => method)).toEqual(['initialize', '_x.ai/auth/info'])
  })

  it('lists models with _x.ai/models/list (including a wrapped result) where the model state names none, and a key is there', async () => {
    const fake = fakeProbe({
      initialize: () => ({ protocolVersion: 1 }),
      '_x.ai/auth/info': () => ({ methodId: null }),
      '_x.ai/models/list': () => ({
        result: {
          currentModelId: 'grok-4.5',
          availableModels: MODEL_STATE.availableModels,
        },
      }),
    })
    const options = await readGrokLaunchOptions({
      command: '/home/me/.grok/bin/grok',
      env: { PATH: '/usr/bin', XAI_API_KEY: 'xai-key' },
      home: '/home/me',
      platform: 'darwin',
      probe: fake.probe,
    })
    expect(options.models.map(({ value }) => value)).toEqual(['grok-4.5'])
    expect(options.defaultModel).toEqual({ value: 'grok-4.5', source: 'config.toml' })
    expect(options.signedOut).toBe(false)
    expect(fake.asked.map(({ method }) => method)).toEqual([
      'initialize',
      '_x.ai/auth/info',
      '_x.ai/models/list',
    ])
  })

  it('offers nothing, without saying it is signed out, where the probe fails', async () => {
    expect(
      await readGrokLaunchOptions({
        command: '/home/me/.grok/bin/grok',
        env: {},
        home: '/home/me',
        platform: 'darwin',
        probe: failingProbe,
      }),
    ).toEqual({
      models: [],
      defaultEfforts: [],
      defaultModel: null,
      defaultEffort: null,
      signedOut: false,
    })
    const broken = fakeProbe({
      initialize: () => {
        throw new Error('refused')
      },
    })
    expect(
      await readGrokLaunchOptions({
        command: '/home/me/.grok/bin/grok',
        env: {},
        home: '/home/me',
        platform: 'darwin',
        probe: broken.probe,
      }),
    ).toMatchObject({ models: [], signedOut: false })
    expect(broken.close).toHaveBeenCalled()
  })
})

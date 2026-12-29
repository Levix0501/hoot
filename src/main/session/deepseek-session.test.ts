import { describe, expect, it } from 'vitest'
import type { ModelCatalogs, Provider } from '../../shared/providers'
import { ownProvider } from '../../shared/providers'
import {
  deepSeekModelsPatch,
  deepSeekPatch,
  deepSeekPluginFolder,
  deepSeekProviderRows,
  deepSeekSkillRows,
} from './deepseek-session'

const relay: Provider = {
  id: 'p-relay',
  name: 'Relay',
  presetId: null,
  planId: null,
  apiKey: 'sk-relay',
  keyHeader: 'x-api-key',
  urls: { anthropic: 'https://relay.example.com/' },
  models: ['deepseek-v4-pro[1m]', 'some-model'],
  cloud: null,
  own: null,
}

/** The configuration of the provider the rows add. */
function added(provider: Provider, model: string, catalogs: ModelCatalogs = {}) {
  const [row] = deepSeekProviderRows(provider, catalogs, model)!
  if (!('insert' in row!)) throw new Error('No provider is added.')
  return row.insert[0]!.config
}

describe('what Hoot gives DeepSeek Harness', () => {
  it('is in the packaged app’s resources, or in the repository', () => {
    const where = {
      resourcesPath: '/Applications/Hoot.app/Contents/Resources',
      appPath: '/work/hoot',
      platform: 'darwin' as const,
    }
    const packaged = deepSeekPluginFolder({ ...where, packaged: true })
    expect(packaged).toBe('/Applications/Hoot.app/Contents/Resources/deepseek-plugin')
    const folder = deepSeekPluginFolder({ ...where, packaged: false })
    expect(folder).toBe('/work/hoot/resources/deepseek-plugin')
    expect(
      deepSeekPluginFolder({
        packaged: true,
        resourcesPath: 'C:\\Hoot\\resources',
        appPath: 'C:\\Hoot\\resources\\app.asar',
        platform: 'win32',
      }),
    ).toBe('C:\\Hoot\\resources\\deepseek-plugin')
    expect(deepSeekPatch(folder)).toMatch(/cordis\.patch\.yml$/)
    expect(deepSeekModelsPatch(folder)).toMatch(/models\.patch\.yml$/)
  })
})

describe("a provider of the user's", () => {
  it('is one of its own to the harness, with the models its agents offer, as models.dev lists them', () => {
    const catalogs: ModelCatalogs = {
      'alibaba-token-plan-cn': [
        {
          id: 'deepseek-v4-pro',
          context: 1_000_000,
          output: 384_000,
          efforts: ['low', 'high', 'max'],
          input: ['text', 'image'],
        },
      ],
    }
    const host = 'https://token-plan.cn-beijing.maas.aliyuncs.com'
    const urls = {
      anthropic: `${host}/apps/anthropic/`,
      responses: `${host}/compatible-mode/v1`,
    }
    const provider = { ...relay, presetId: 'bailian-plan', urls }
    const rows = deepSeekProviderRows(provider, catalogs, 'typed-by-hand')!
    expect(rows).toEqual([
      {
        insert: [
          {
            id: 'hoot-provider',
            name: '@deepseek-ai/dsh-llm-pi-ai/provider',
            config: {
              provider: 'hoot-p-relay',
              displayName: 'Relay',
              // Its key is nowhere in the patch, which names the variable it is in.
              apiKeyEnv: 'HOOT_PROVIDER_KEY',
              api: 'anthropic-messages',
              baseURL: `${host}/apps/anthropic`,
              models: [
                {
                  id: 'deepseek-v4-pro',
                  name: 'deepseek-v4-pro',
                  contextWindow: 1_000_000,
                  maxTokens: 384_000,
                  input: ['text', 'image'],
                  reasoningEfforts: { low: 'low', high: 'high', max: 'max' },
                },
                {
                  id: 'some-model',
                  name: 'some-model',
                  contextWindow: 128_000,
                  maxTokens: 16_384,
                  input: ['text'],
                  reasoningEfforts: false,
                },
                expect.objectContaining({ id: 'typed-by-hand' }),
              ],
            },
          },
        ],
      },
      // Nor does the harness have DeepSeek name the conversation.
      { id: 'auxiliary-model', config: { candidates: [] } },
    ])
    expect(JSON.stringify(rows)).not.toContain('sk-relay')
  })

  it('gets its key as it takes it, at the address of its format', () => {
    const bearer = added({ ...relay, keyHeader: 'bearer' }, 'some-model')
    expect(bearer.headers).toEqual({ authorization: 'Bearer sk-relay' })
    const responses = { responses: 'https://relay.example.com/v1/' }
    expect(added({ ...relay, keyHeader: 'bearer', urls: responses }, 'some-model')).toMatchObject({
      api: 'openai-responses',
      baseURL: 'https://relay.example.com/v1',
    })
    // OpenAI's format has one way to send a key.
    expect(added({ ...relay, keyHeader: 'bearer', urls: responses }, 'm')).not.toHaveProperty(
      'headers',
    )
  })

  it("at DeepSeek's own address is the one the harness has, with Hoot's key to answer, search and name by", () => {
    const provider = { ...relay, urls: { anthropic: 'https://api.deepseek.com/anthropic/' } }
    expect(deepSeekProviderRows(provider, {}, 'deepseek-flash')).toEqual([
      {
        id: 'llm-deepseek',
        config: {
          apiKeyEnv: 'HOOT_PROVIDER_KEY',
          baseURL: 'https://api.deepseek.com/anthropic',
        },
      },
      {
        id: 'web-search-deepseek',
        config: {
          apiKeyEnv: 'HOOT_PROVIDER_KEY',
          baseURL: 'https://api.deepseek.com/anthropic/v1',
        },
      },
      {
        id: 'auxiliary-model',
        config: { candidates: [{ provider: 'deepseek-official', model: 'deepseek-flash' }] },
      },
    ])
  })

  it('is told of nowhere on its own models, or without an address it takes', () => {
    expect(deepSeekProviderRows(ownProvider('deepseek'), {}, 'deepseek-flash')).toBeNull()
    expect(deepSeekProviderRows({ ...relay, urls: {} }, {}, 'm')).toBeNull()
  })
})

describe('the skills Hoot gives agents', () => {
  it('are looked for in the folders they are in, beside those of the user', () => {
    expect(deepSeekSkillRows([])).toEqual([])
    expect(deepSeekSkillRows(['/hoot/skills/browser', '/hoot/skills/notes'])).toEqual([
      {
        insert: [
          {
            id: 'hoot-skills',
            name: '@deepseek-ai/dsh-skill-filesystem',
            config: {
              providerName: 'hoot',
              includeDefaultRoots: false,
              customSkillDirs: ['/hoot/skills'],
              watch: false,
            },
          },
        ],
      },
    ])
  })
})

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ModelCatalogs, Provider } from '../../shared/providers'
import {
  buildGrokConfigEnv,
  grokConfigToml,
  grokHomeOf,
  grokProviderSettings,
  prepareGrokHome,
  tomlKey,
} from './grok-session'

const relay: Provider = {
  id: 'p-relay',
  name: 'Relay',
  presetId: null,
  planId: null,
  apiKey: 'sk-relay',
  keyHeader: 'x-api-key',
  urls: { anthropic: 'https://relay.example.com/' },
  models: ['claude-x[1m]', 'model-y'],
  cloud: null,
  own: null,
}

const catalogs: ModelCatalogs = {
  anthropic: [
    { id: 'claude-x', context: 200_000, output: 64_000, efforts: ['low', 'high', 'max'] },
    { id: 'model-y', context: 128_000, output: 16_000, efforts: [] },
  ],
}

let root: string

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-grok-session-'))
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('where Grok Build keeps its files', () => {
  it('is ~/.grok, or $GROK_HOME where that is an absolute path', () => {
    expect(grokHomeOf('/home/me', { PATH: '/usr/bin' }, 'darwin')).toBe('/home/me/.grok')
    expect(grokHomeOf('/home/me', { GROK_HOME: '/data/grok' }, 'darwin')).toBe('/data/grok')
    expect(grokHomeOf('/home/me', { GROK_HOME: 'relative/grok' }, 'darwin')).toBe('/home/me/.grok')
    expect(grokHomeOf('C:\\Users\\me', { grok_home: 'D:\\grok' }, 'win32')).toBe('D:\\grok')
  })

  it('writes TOML keys bare where they can be, and quoted elsewhere', () => {
    expect(tomlKey('hoot-claude-x')).toBe('hoot-claude-x')
    expect(tomlKey('a.b')).toBe('"a.b"')
  })
})

describe('grokProviderSettings', () => {
  it('reaches an Anthropic-compatible provider at its /v1 address, with the version header', () => {
    expect(grokProviderSettings(relay)).toEqual({
      baseUrl: 'https://relay.example.com/v1',
      apiBackend: 'messages',
      headers: { 'anthropic-version': '2023-06-01' },
      envHeaders: { 'x-api-key': 'HOOT_PROVIDER_KEY' },
    })
    expect(
      grokProviderSettings({ ...relay, keyHeader: 'bearer', urls: { anthropic: 'https://a/v1/' } }),
    ).toEqual({
      baseUrl: 'https://a/v1',
      apiBackend: 'messages',
      headers: { 'anthropic-version': '2023-06-01' },
      envHeaders: {},
    })
  })

  it('reaches a Responses provider at its address without a trailing slash', () => {
    const provider: Provider = {
      ...relay,
      keyHeader: 'bearer',
      urls: { responses: 'https://relay.example.com/v1/' },
    }
    expect(grokProviderSettings(provider)).toEqual({
      baseUrl: 'https://relay.example.com/v1',
      apiBackend: 'responses',
      headers: {},
      envHeaders: {},
    })
  })

  it('is nothing for a provider that serves neither format', () => {
    expect(grokProviderSettings({ ...relay, urls: {} })).toBeNull()
  })
})

describe('grokConfigToml', () => {
  it('keeps the user’s configuration and adds Hoot’s provider and each model under its key', () => {
    const config = grokConfigToml({
      provider: relay,
      models: ['claude-x', 'model-y', 'claude-x'],
      catalogs,
      existing: 'theme = "dark"\n',
    })!
    expect(config.startsWith('theme = "dark"\n\n[model_providers.hoot]\n')).toBe(true)
    expect(config).toContain(
      [
        '[model_providers.hoot]',
        'base_url = "https://relay.example.com/v1"',
        'api_backend = "messages"',
        'env_key = "HOOT_PROVIDER_KEY"',
        'extra_headers = { "anthropic-version" = "2023-06-01" }',
        'env_http_headers = { "x-api-key" = "HOOT_PROVIDER_KEY" }',
      ].join('\n'),
    )
    expect(config).toContain(
      [
        '[model.hoot-claude-x]',
        'model = "claude-x"',
        'name = "claude-x"',
        'model_provider = "hoot"',
        'context_window = 200000',
        'reasoning_efforts = ["low", "high"]',
      ].join('\n'),
    )
    expect(config).toContain(
      [
        '[model.hoot-model-y]',
        'model = "model-y"',
        'name = "model-y"',
        'model_provider = "hoot"',
        'context_window = 128000',
      ].join('\n'),
    )
    // Only once, and not with efforts the model does not take.
    expect(config.match(/\[model\.hoot-claude-x\]/g)).toHaveLength(1)
    expect(config).not.toContain('"max"')
  })

  it('leaves out what models.dev does not tell, and is nothing without a format', () => {
    const config = grokConfigToml({ provider: relay, models: ['unknown'], catalogs: {} })!
    expect(config).toContain('[model.hoot-unknown]')
    expect(config).not.toContain('context_window')
    expect(config).not.toContain('reasoning_efforts')
    expect(
      grokConfigToml({ provider: { ...relay, urls: {} }, models: ['m'], catalogs: {} }),
    ).toBeNull()
  })
})

describe('buildGrokConfigEnv', () => {
  it('merges the default models, the updater and the skills folders into GROK_CONFIG', () => {
    const existing = {
      GROK_CONFIG: JSON.stringify({
        models: { default: 'old', fast: 'grok-mini' },
        cli: { auto_update: true, theme: 'dark' },
        skills: { paths: ['/mine'] },
      }),
    }
    const { GROK_CONFIG } = buildGrokConfigEnv({
      defaultModelKey: 'hoot-claude-x',
      disableAutoUpdate: true,
      skillDirs: ['/hoot/skills', '/mine'],
      existing,
    })
    expect(JSON.parse(GROK_CONFIG)).toEqual({
      models: { default: 'hoot-claude-x', session_summary: 'hoot-claude-x', fast: 'grok-mini' },
      cli: { auto_update: false, theme: 'dark' },
      skills: { paths: ['/mine', '/hoot/skills'] },
    })
  })

  it('adds nothing of the models or cli where the session names none', () => {
    const { GROK_CONFIG } = buildGrokConfigEnv({
      defaultModelKey: null,
      disableAutoUpdate: false,
    })
    expect(JSON.parse(GROK_CONFIG)).toEqual({})
  })
})

describe('prepareGrokHome', () => {
  // A darwin session's links to the user's folders are plain symlinks, which Windows cannot make for a folder.
  it.skipIf(process.platform === 'win32')(
    'mirrors the user’s folder without its sign-ins or locks, and writes Hoot’s provider',
    async () => {
      const home = path.join(root, 'home')
      const userGrok = path.join(home, '.grok')
      await fs.mkdir(path.join(userGrok, 'sessions'), { recursive: true })
      await fs.mkdir(path.join(userGrok, 'skills'), { recursive: true })
      await fs.writeFile(path.join(userGrok, 'pager.toml'), 'pager = "less"\n')
      await fs.writeFile(path.join(userGrok, 'config.toml'), 'theme = "dark"\n')
      for (const name of ['auth.json', 'token.json', 'state.lock']) {
        await fs.writeFile(path.join(userGrok, name), 'secret')
      }
      const folder = path.join(root, 'settings')
      const env = {
        PATH: '/usr/bin',
        XAI_API_KEY: 'xai-user-secret',
        GROK_CODE_XAI_API_KEY: 'xai-legacy-secret',
        GROK_CONFIG: JSON.stringify({ cli: { theme: 'dark' } }),
      }
      const given = (await prepareGrokHome({
        home,
        env,
        folder,
        sessionId: 's-1',
        provider: relay,
        models: ['claude-x', 'model-y'],
        model: 'claude-x',
        catalogs,
        skills: ['/hooks/.agents/skills/browser', '/hooks/.agents/skills/notes'],
        platform: 'darwin',
      }))!

      const grokHome = path.join(folder, 's-1.grok-home')
      expect(given.grokHome).toBe(grokHome)
      expect(given.cleanupDir).toBe(grokHome)
      expect(given.defaultModelKey).toBe('hoot-claude-x')
      expect(given.keyByModelId).toEqual({
        'claude-x': 'hoot-claude-x',
        'model-y': 'hoot-model-y',
      })
      expect(given.modelIdByKey).toEqual({
        'hoot-claude-x': 'claude-x',
        'hoot-model-y': 'model-y',
      })
      expect(given.env.GROK_HOME).toBe(grokHome)
      expect(given.env.HOOT_PROVIDER_KEY).toBe('sk-relay')
      expect(given.env.PATH).toBe('/usr/bin')
      expect(given.env).not.toHaveProperty('XAI_API_KEY')
      expect(given.env).not.toHaveProperty('GROK_CODE_XAI_API_KEY')
      expect(JSON.parse(given.env.GROK_CONFIG!)).toEqual({
        cli: { theme: 'dark', auto_update: false },
        models: { default: 'hoot-claude-x', session_summary: 'hoot-claude-x' },
        skills: { paths: ['/hooks/.agents/skills'] },
      })

      // Shared folders and settings are links to the user's own; sign-ins and locks are nowhere.
      for (const name of ['sessions', 'skills']) {
        const stats = await fs.lstat(path.join(grokHome, name))
        expect(stats.isSymbolicLink()).toBe(true)
        expect(await fs.readlink(path.join(grokHome, name))).toBe(path.join(userGrok, name))
      }
      const pager = await fs.lstat(path.join(grokHome, 'pager.toml'))
      expect(pager.isSymbolicLink()).toBe(true)
      for (const name of ['auth.json', 'token.json', 'state.lock']) {
        await expect(fs.lstat(path.join(grokHome, name))).rejects.toThrow(/ENOENT/)
      }
      const config = await fs.readFile(path.join(grokHome, 'config.toml'), 'utf8')
      expect(config.startsWith('theme = "dark"\n\n[model_providers.hoot]')).toBe(true)
      expect(config).toContain('env_http_headers = { "x-api-key" = "HOOT_PROVIDER_KEY" }')

      // The session's key is nowhere in its configuration.
      expect(config).not.toContain('sk-relay')
    },
  )

  it('writes the provider of a Responses backend without Anthropic’s headers, linking nothing that is not there', async () => {
    const home = path.join(root, 'home')
    const userGrok = path.join(home, '.grok')
    await fs.mkdir(userGrok, { recursive: true })
    await fs.writeFile(path.join(userGrok, 'pager.toml'), 'pager = "less"\n')
    const given = (await prepareGrokHome({
      home,
      env: { PATH: '/usr/bin' },
      folder: path.join(root, 'settings'),
      sessionId: 's-2',
      provider: {
        ...relay,
        urls: { responses: 'https://relay.example.com/v1/' },
        keyHeader: 'bearer',
      },
      models: ['model-y'],
      model: null,
      catalogs: {},
      platform: 'darwin',
    }))!
    expect(given.defaultModelKey).toBe('hoot-model-y')
    expect(await fs.lstat(path.join(given.grokHome, 'config.toml')).then((s) => s.isFile())).toBe(
      true,
    )
    const config = await fs.readFile(path.join(given.grokHome, 'config.toml'), 'utf8')
    expect(config).toContain('api_backend = "responses"')
    expect(config).toContain('base_url = "https://relay.example.com/v1"')
    expect(config).not.toContain('anthropic-version')
    expect(config).not.toContain('env_http_headers')
    // Not there in the user's folder: nothing to link.
    await expect(fs.lstat(path.join(given.grokHome, 'sessions'))).rejects.toThrow(/ENOENT/)
    expect(JSON.parse(given.env.GROK_CONFIG!)).toEqual({
      cli: { auto_update: false },
      models: { default: 'hoot-model-y', session_summary: 'hoot-model-y' },
    })
  })

  it('is nothing for a provider that serves neither format', async () => {
    expect(
      await prepareGrokHome({
        home: root,
        env: {},
        folder: path.join(root, 'settings'),
        sessionId: 's-3',
        provider: { ...relay, urls: {} },
        models: ['m'],
        model: null,
        catalogs: {},
      }),
    ).toBeNull()
  })

  it('leaves the updater on where asked to, and writes the key nowhere in config.toml', async () => {
    const given = (await prepareGrokHome({
      home: path.join(root, 'home'),
      env: {},
      folder: path.join(root, 'settings'),
      sessionId: 's-4',
      provider: relay,
      models: ['claude-x'],
      model: 'claude-x',
      catalogs,
      disableAutoUpdate: false,
    }))!
    expect(JSON.parse(given.env.GROK_CONFIG!).cli).toBeUndefined()
    const config = await fs.readFile(path.join(given.grokHome, 'config.toml'), 'utf8')
    expect(config).not.toContain('sk-relay')
  })
})

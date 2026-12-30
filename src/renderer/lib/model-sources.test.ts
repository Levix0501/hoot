import { describe, expect, it, vi } from 'vitest'
import type { AgentLaunchOptions, AgentState } from '../../shared/agents'
import {
  OWN_PROVIDER_IDS,
  ownProvider,
  presetById,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import type { CodingToolId } from '../../shared/tools'
import { modelSources, startNote } from './model-sources'

vi.mock('../store/app-store', () => ({ useAppStore: () => undefined }))

const deepseek: Provider = {
  id: 'p-deepseek',
  name: 'DeepSeek',
  presetId: 'deepseek',
  planId: null,
  apiKey: 'sk-deepseek',
  keyHeader: 'bearer',
  // At the addresses of its preset, whose models models.dev lists.
  urls: { ...presetById('deepseek')!.urls },
  models: ['deepseek-pro'],
  cloud: null,
  own: null,
}

/** One of the user's own, which Codex cannot run. */
const relay: Provider = {
  ...deepseek,
  id: 'p-relay',
  name: 'Relay',
  presetId: null,
  urls: { anthropic: 'https://relay.example.com' },
  models: ['glm-5'],
}

const catalogs: ModelCatalogs = {
  deepseek: ['deepseek-pro', 'deepseek-flash'].map((id) => ({
    id,
    context: 1_000_000,
    output: null,
    efforts: [],
  })),
}

/** A harness once the pages have read what it offers on its own account. */
function read(
  id: CodingToolId,
  launchOptions: Partial<AgentLaunchOptions>,
  change: Partial<AgentState> = {},
): AgentState {
  return {
    id,
    checking: false,
    detected: true,
    installation: null,
    latest: null,
    latestFailed: false,
    stable: null,
    releases: null,
    follow: { kind: 'latest' },
    installRoute: 'official',
    copies: [],
    nodeRequirement: null,
    operation: null,
    launchOptions: {
      models: [],
      defaultEfforts: [],
      defaultModel: null,
      defaultEffort: null,
      signedOut: false,
      ...launchOptions,
    },
    readingLaunchOptions: false,
    ...change,
  }
}

const OPUS = { value: 'opus', label: 'Opus', efforts: [] }

/** The sources of a harness, each by its provider's name with its models, those picked for it and the others. */
const sources = (harness: CodingToolId, state?: AgentState) =>
  modelSources(harness, [deepseek, relay], state, catalogs).map(
    ({ provider, models, more, note }) => [
      provider.name,
      models.map(({ value }) => value),
      more,
      note,
    ],
  )

/** What a source of Pi's own account says of why it offers no models. */
const own = (state?: AgentState) => sources('pi', state)[0]![3]

/** What there is to say of an agent of a harness with a model of a provider. */
const note = (
  harness: CodingToolId,
  model: string | null,
  provider: Provider | undefined,
  state?: AgentState,
) => startNote({ harness, model }, provider, state, catalogs)

describe('where the models of a harness come from', () => {
  it('is its own account first, then the providers it can run, with what each serves besides', () => {
    expect(sources('claude', read('claude', { models: [OPUS] }))).toEqual([
      ['Claude subscription', ['opus'], [], null],
      ['DeepSeek', ['deepseek-pro'], ['deepseek-flash'], null],
      // What a provider of the user's own serves is not known.
      ['Relay', ['glm-5'], [], null],
    ])
    expect(sources('codex', read('codex', {})).map(([name]) => name)).toEqual([
      'ChatGPT subscription',
      'DeepSeek',
    ])
    expect(sources('antigravity', read('antigravity', {}))).toEqual([['Google AI', [], [], null]])
  })

  it('tells why a harness offers none on its own account, where Hoot knows it', () => {
    expect(own()).toBe('reading')
    expect(own(read('pi', {}, { readingLaunchOptions: true }))).toBe('reading')
    expect(own(read('pi', {}, { checking: true, detected: false }))).toBe('reading')
    expect(own(read('pi', { signedOut: true }))).toBe('signed-out')
    expect(own(read('pi', {}))).toBeNull()
    // Those read before stay while they are read anew.
    const again = read('pi', { models: [OPUS] }, { readingLaunchOptions: true })
    expect(own(again)).toBeNull()
  })
})

describe('what there is to say of where an agent starts', () => {
  it('is that its provider is gone or cannot run its harness', () => {
    expect(note('claude', 'deepseek-pro', undefined)).toBe('provider')
    expect(note('codex', 'glm-5', relay)).toBe('provider')
    expect(note('claude', 'glm-5', relay)).toBeNull()
  })

  it('is that its model is not offered any more', () => {
    expect(note('claude', 'deepseek-pro', deepseek)).toBeNull()
    expect(note('claude', 'deepseek-flash', deepseek)).toBe('model')
    const claude = ownProvider('claude')
    expect(note('claude', 'opus', claude, read('claude', { models: [OPUS] }))).toBeNull()
    expect(note('claude', 'gone', claude, read('claude', { models: [OPUS] }))).toBe('model')
    // Which models there are is not known.
    expect(note('claude', 'gone', claude, read('claude', {}))).toBeNull()
    expect(note('claude', 'gone', claude)).toBeNull()
  })

  it('is, on its harness’s own account, that it is signed in to none, or its models are being read', () => {
    const pi = ownProvider('pi')
    expect(pi.id).toBe(OWN_PROVIDER_IDS.pi)
    expect(note('pi', null, pi)).toBe('reading')
    expect(note('pi', null, pi, read('pi', { signedOut: true }))).toBe('signed-out')
    expect(note('pi', 'gpt-5', pi, read('pi', { signedOut: true }))).toBe('signed-out')
    expect(note('pi', null, pi, read('pi', {}))).toBeNull()
    expect(note('pi', null, deepseek, read('pi', { signedOut: true }))).toBeNull()
  })
})

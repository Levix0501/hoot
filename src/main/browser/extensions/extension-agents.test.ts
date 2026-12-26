import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionAgent } from '../../../shared/browser-extensions'
import type { Language } from '../../../shared/i18n/languages'
import { ExtensionAgents, type AgentsToAsk } from './extension-agents'
import type { TellEvent } from './extension-api'
import { BLOCKER, callMethod, runningExtension } from './test-support'

const AGENT: ExtensionAgent = {
  id: 'a1',
  name: 'Claude',
  harness: 'Claude Code',
  isDefault: true,
}

const extension = runningExtension({ permissions: ['hoot'] })
const other = runningExtension({ permissions: ['hoot'] }, BLOCKER)

/** A question that an agent was asked, for a test to answer. */
interface Asked {
  agentId: string
  text: string
  write(written: string): void
  answer(answer: string): void
}

let asked: Asked[]
let language: Language
let agents: ExtensionAgents
const tell = vi.fn<TellEvent>()

/** Agents that answer once a test has them, and fail once they are stopped. */
const agentsToAsk: AgentsToAsk = {
  list: async () => [AGENT],
  ask: (agentId, text, signal, onText) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Stopped.')))
      asked.push({ agentId, text, write: onText, answer: resolve })
    }),
}

const call = (name: string, ...args: unknown[]) =>
  callMethod(agents.methods, extension, `hoot.${name}`, ...args)

const ask = (id: string, from = extension) =>
  callMethod(agents.methods, from, 'hoot.ask', { id, agentId: 'a1', text: `Question ${id}` })

/** What the extensions were told, and which of them. */
const told = () =>
  tell.mock.calls.map(([name, args, only]) => [name, args(extension), only] as const)

beforeEach(() => {
  vi.useFakeTimers()
  asked = []
  language = 'en'
  tell.mockReset()
  agents = new ExtensionAgents(agentsToAsk, () => language, tell)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('chrome.hoot', () => {
  it('gives the agents there are, and the language Hoot shows in, also as it changes', async () => {
    expect(await call('getAgents')).toEqual([AGENT])
    expect(await call('getLanguage')).toBe('en')
    language = 'zh-CN'
    agents.languageChanged()
    expect(told()).toEqual([['hoot.onLanguageChanged', ['zh-CN'], undefined]])
  })

  it('puts a question to an agent as it is, and tells the extension that asked how far the answer is, now and then', async () => {
    const answered = ask('q1')
    expect(asked).toMatchObject([{ agentId: 'a1', text: 'Question q1' }])
    asked[0]!.write('Bon')
    asked[0]!.write('Bonjo')
    await vi.advanceTimersByTimeAsync(200)
    asked[0]!.write('Bonjour')
    asked[0]!.answer('Bonjour.')
    expect(await answered).toBe('Bonjour.')
    expect(told()).toEqual([
      ['hoot.onAnswering', [{ id: 'q1', text: 'Bon' }], extension.id],
      ['hoot.onAnswering', [{ id: 'q1', text: 'Bonjour' }], extension.id],
    ])
  })

  it('stops the question an extension names, of its own alone', async () => {
    const mine = ask('q1')
    const theirs = ask('q1', other)
    await call('stopAsking', 'q2')
    await call('stopAsking', 'q1')
    await expect(mine).rejects.toThrow('Stopped.')
    asked[1]!.answer('Bonjour.')
    expect(await theirs).toBe('Bonjour.')
  })

  it('stops all an extension asked once it is off', async () => {
    const questions = [ask('q1'), ask('q2')]
    const theirs = ask('q1', other)
    agents.remove(extension.id)
    const outcomes = await Promise.allSettled(questions)
    expect(outcomes.map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    asked[2]!.answer('Bonjour.')
    expect(await theirs).toBe('Bonjour.')
  })

  it('takes an id for one question at a time, and refuses what is none', async () => {
    const first = ask('q1')
    await expect(ask('q1')).rejects.toThrow('There is a question with the id q1 already.')
    asked[0]!.answer('Bonjour.')
    await first
    const second = ask('q1')
    asked[1]!.answer('Salut.')
    expect(await second).toBe('Salut.')
    const invalid = [
      undefined,
      { id: 'q2', agentId: 'a1' },
      { id: 'q2', agentId: 'a1', text: '' },
      { id: '', agentId: 'a1', text: 'Hello' },
    ]
    for (const question of invalid) {
      await expect(call('ask', question)).rejects.toThrow('Argument 1 is not valid')
    }
    expect(asked).toHaveLength(2)
  })
})

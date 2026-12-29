import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as acp from '@agentclientprotocol/sdk'
import { afterAll, expect, it } from 'vitest'
import { removeTestFolder } from '../main/test-support'
import { startAgent, type AgentListener } from './agent'

const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'hoot-acp-agent-')))
afterAll(() => removeTestFolder(root))

/** An agent that speaks the protocol by hand: `body` answers a request of Hoot's, `message`. */
function agentOf(body: string): string[] {
  const file = path.join(root, `${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(
    file,
    `import readline from 'node:readline'
const say = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  ${body}
})
`,
  )
  return [file]
}

/** What an agent told Hoot, which allows it all it asks. */
function listening() {
  const told: unknown[] = []
  const listener: AgentListener = {
    updated: (update) => told.push(update),
    asked: async (request) => ({
      outcome: { outcome: 'selected', optionId: request.options[0]!.optionId },
    }),
    told: (message) => told.push(message),
  }
  return { listener, told }
}

it('talks with an agent by the protocol, and with a plugin in it beside that', async () => {
  const { listener, told } = listening()
  const agent = startAgent(
    process.execPath,
    agentOf(`
  if (message.method === 'session/new') {
    say({ method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } } } })
    say({ id: 'ask', method: 'session/request_permission', params: { sessionId: 's', toolCall: { toolCallId: 'c' }, options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }] } })
    globalThis.id = message.id
  } else if (message.id === 'ask') {
    process.once('message', (given) => {
      process.send({ given, answer: message.result })
      say({ id: globalThis.id, result: { sessionId: process.cwd() } })
    })
  }`),
    listener,
  )
  const begun = agent.request(acp.methods.agent.session.new, { cwd: root, mcpServers: [] })
  agent.tell({ do: 'something' })
  // It runs where the session does.
  expect((await begun).sessionId).toBe(process.cwd())
  expect(told).toEqual([
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } },
    {
      given: { do: 'something' },
      answer: { outcome: { outcome: 'selected', optionId: 'yes' } },
    },
  ])
  agent.close()
  expect(await agent.ended).toEqual({ code: 0, errors: '' })
})

it('tells how an agent ended, with the end of what it said went wrong', async () => {
  const agent = startAgent(
    process.execPath,
    agentOf(`
  process.stderr.write('x'.repeat(10_000) + 'No such model\\n', () => process.exit(3))`),
    listening().listener,
  )
  const asked = agent.request(acp.methods.agent.initialize, {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: {},
  })
  await expect(asked).rejects.toThrow('ACP connection closed')
  const { code, errors } = await agent.ended
  expect(code).toBe(3)
  expect(errors).toMatch(/^x+No such model$/)
  expect(errors.length).toBeLessThan(5_000)
})

it('ends one that does not by itself, and says why one could not be started', async () => {
  const stuck = startAgent(
    process.execPath,
    agentOf(`setInterval(() => {}, 1_000); say({ id: message.id, result: {} })`),
    listening().listener,
  )
  await stuck.request(acp.methods.agent.initialize, {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: {},
  })
  stuck.close()
  expect((await stuck.ended).code).not.toBe(0)
  const gone = startAgent(path.join(root, 'gone'), [], listening().listener)
  expect(await gone.ended).toEqual({ code: null, errors: expect.stringContaining('ENOENT') })
})

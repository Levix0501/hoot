import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'

/** How long an agent may take to end once Hoot no longer talks to it. */
const END_MS = 1_500
/** How much of what an agent wrote to its error output is kept, in UTF-16 code units. */
const KEPT_ERRORS = 4_000

/** What an agent tells, and asks. */
export interface AgentListener {
  /** Something of the conversation, as the protocol tells it. */
  updated(update: acp.SessionUpdate): void
  /** It asks to be allowed a call; the signal aborts once it no longer does. */
  asked(
    request: acp.RequestPermissionRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.RequestPermissionResponse>
  /** It asks the user for input in a form (an ACP elicitation); the signal aborts once it no longer does. */
  elicited?(
    request: acp.CreateElicitationRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.CreateElicitationResponse>
  /**
   * A request of the agent's that no method of the protocol handles, as an
   * extension of the agent's; the signal aborts once the agent no longer
   * waits for it. Registered only where given, so that other agents answer
   * such a request as the protocol says.
   */
  extRequested?(method: string, params: unknown, withdrawn: AbortSignal): Promise<unknown>
  /** A notification of the agent's that no method of the protocol handles. */
  extNotified?(method: string, params: unknown): void
  /** What a plugin of Hoot's in it tells, over the channel Node.js gives the two. */
  told(message: unknown): void
}

/** How an agent ended. */
export interface AgentEnd {
  /** Its exit code; `null` where it had none, as one that was killed or never started. */
  code: number | null
  /** The end of what it wrote to its error output. */
  errors: string
}

/** The user's agent, as a process of its own that Hoot talks to over the Agent Client Protocol. */
export interface Agent {
  request: acp.ClientContext['request']
  notify: acp.ClientContext['notify']
  /** Tells a plugin of Hoot's in it something. */
  tell(message: object): void
  /** Settles once its process has ended. */
  ended: Promise<AgentEnd>
  /** Has it end by itself, which it does as nobody talks to it any more, or else ends it. */
  close(): void
}

/**
 * Starts an agent in the folder of this process. It gets a process group of
 * its own, so that what ends this session's terminal leaves it the time to
 * put away what it is at.
 */
export function startAgent(
  file: string,
  args: readonly string[],
  listener: AgentListener,
  options: { ipc?: boolean } = {},
): Agent {
  const windows = process.platform === 'win32'
  const withIpc = options.ipc ?? true
  const child = spawn(file, args, {
    stdio: withIpc ? ['pipe', 'pipe', 'pipe', 'ipc'] : ['pipe', 'pipe', 'pipe'],
    detached: !windows,
    windowsHide: true,
  })
  let errors = ''
  child.stderr!.setEncoding('utf8').on('data', (text: string) => {
    errors = (errors + text).slice(-KEPT_ERRORS)
  })
  child.stdin!.on('error', () => {})
  child.on('message', (message) => listener.told(message))
  const ended = new Promise<AgentEnd>((resolve) => {
    child.on('error', (error) => {
      // Such as a message to one that has ended, which its end tells.
      if (child.pid === undefined) resolve({ code: null, errors: error.message })
    })
    child.on('close', (code) => resolve({ code, errors: errors.trim() }))
  })
  let app = acp
    .client({ name: 'hoot' })
    .onRequest(acp.methods.client.session.requestPermission, ({ params, signal }) =>
      listener.asked(params, signal),
    )
    .onRequest(
      acp.methods.client.elicitation.create,
      ({ params, signal }) =>
        listener.elicited?.(params, signal) ?? Promise.resolve({ action: 'decline' as const }),
    )
    .onNotification(acp.methods.client.session.update, ({ params }) =>
      listener.updated(params.update),
    )
  if (listener.extRequested !== undefined) {
    const extRequested = listener.extRequested
    app = app.onRequest('*', (context) => {
      const { method, params, signal } = context as unknown as {
        method: string
        params: unknown
        signal: AbortSignal
      }
      return extRequested(method, params, signal)
    })
  }
  if (listener.extNotified !== undefined) {
    const extNotified = listener.extNotified
    app = app.onNotification('*', (context) => {
      const { method, params } = context as unknown as { method: string; params: unknown }
      // The SDK invokes wildcard notification handlers alongside named ones.
      if (method === acp.methods.client.session.update) return
      extNotified(method, params)
    })
  }
  const connection = app.connect(
    acp.ndJsonStream(
      Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
    ),
  )
  const { agent } = connection
  return {
    request: agent.request.bind(agent),
    notify: agent.notify.bind(agent),
    tell: (message) => {
      if (child.connected) child.send(message)
    },
    ended,
    close: () => {
      child.stdin!.end()
      const timer = setTimeout(() => {
        try {
          if (windows || child.pid === undefined) child.kill('SIGKILL')
          else process.kill(-child.pid, 'SIGKILL')
        } catch {
          // It has ended.
        }
      }, END_MS)
      void ended.then(() => clearTimeout(timer))
    },
  }
}

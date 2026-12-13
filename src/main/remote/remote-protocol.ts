import { z } from 'zod'
import type { RemoteProject } from '../../shared/remote'
import { cleanName } from './pairing'

/**
 * What two Hoots say over a connection of the session protocol: the client
 * says hello, the host welcomes it if they paired, or refuses it, and from
 * then on both call each other's functions through birpc, one JSON line a
 * message.
 */

/**
 * The ALPN protocol of a connection over which a paired computer works with
 * this one. It stays the same from version to version, which hello and
 * welcome carry, so that a Hoot can tell another that their versions cannot
 * work together.
 */
export const SESSION_PROTOCOL = 'hoot'

/** The longest line of a session connection. */
export const MAX_SESSION_LINE = 8 * 1024 * 1024

/** The longest line before the two ends greeted each other: before either knows the other. */
export const MAX_GREETING_LINE = 4_096

/** How long a connection waits for the other end's hello or welcome. */
export const GREETING_TIMEOUT_MS = 15_000

/** How long a remote call waits for its answer. */
export const CALL_TIMEOUT_MS = 30_000

/** How often a client checks that the host is still there. */
export const PING_INTERVAL_MS = 15_000

/** How long a connection may be silent before it is taken for dead. */
export const IDLE_TIMEOUT_MS = 45_000

/** What the host does for a paired computer. */
export interface HostFunctions {
  listProjects(): RemoteProject[]
  ping(): true
}

/** What a paired computer does for the host. */
export interface ClientFunctions {
  projectsChanged(projects: RemoteProject[]): void
}

const name = z.string().max(1_000).transform(cleanName)

export const helloMessage = z.object({
  type: z.literal('hello'),
  protocol: z.number(),
  name,
})

export const welcomeMessage = z.object({
  type: z.literal('welcome'),
  protocol: z.number(),
  name,
})

export const refusedMessage = z.object({
  type: z.literal('refused'),
  reason: z.enum(['unpaired', 'incompatible']),
})

/** The most projects a computer lists, which this one keeps with the other settings. */
export const MAX_REMOTE_PROJECTS = 1_000

export const remoteProject = z.object({
  id: z.number(),
  root: z.string().max(4_096),
  name: z.string().max(1_000),
})

export const remoteProjects = z.array(remoteProject).max(MAX_REMOTE_PROJECTS)

/** A birpc message as it may come from the other end, before birpc reads it. */
export const rpcMessage = z.union([
  z.object({
    t: z.literal('q'),
    i: z.string().optional(),
    m: z.string(),
    a: z.array(z.unknown()),
    o: z.boolean().optional(),
  }),
  z.object({
    t: z.literal('s'),
    i: z.string(),
    r: z.unknown().optional(),
    e: z.unknown().optional(),
  }),
])

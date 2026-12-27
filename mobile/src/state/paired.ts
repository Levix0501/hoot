import { z } from 'zod'
import type { PairedComputer } from './store'

/**
 * The computers the phone paired with, as its file keeps them, and the
 * addresses it keeps for each.
 */

/** The most addresses the phone keeps for a computer. */
export const MAX_HOSTS = 16

const id = z.string().regex(/^[0-9a-f]{64}$/)
const name = z.string().max(1_000)
/** As the user typed it, which may be any name: what the computer says is checked on its own. */
const host = z.string().min(1).max(1_000)
const port = z.number().int().min(1).max(65_535)
/** None as the app kept a computer before it knew of relays. */
const relay = z.object({ host, port }).nullable().catch(null)

/**
 * A computer as the file keeps it: with all of its addresses, or, as the
 * app kept it before it knew more than one, with the one it was paired at.
 */
const keptComputer = z.union([
  z.object({ id, name, hosts: z.array(host).min(1).max(MAX_HOSTS), port, relay }),
  z
    .object({ id, name, host, port, relay })
    .transform(({ host: only, ...computer }) => ({ ...computer, hosts: [only] })),
])

/** The computers in the file's content, passing over any it cannot read. */
export function readComputers(content: string): PairedComputer[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((item) => {
    const computer = keptComputer.safeParse(item)
    return computer.success ? [computer.data] : []
  })
}

/** Whether a host is an IPv4 or IPv6 address, which a computer can tell of itself. */
function isAddress(text: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(text) || text.includes(':')
}

/**
 * The addresses to keep for a computer once it told those it has now,
 * `told`: the one the phone reached it at, unless that is `null` for its
 * relay, then those, then any names the user typed, which the computer
 * cannot know of itself. Addresses it no longer has are let go, as a
 * network may give them to other computers, unless none would be left.
 */
export function keptHosts(
  kept: readonly string[],
  told: readonly string[],
  reached: string | null,
): string[] {
  const names = kept.filter((known) => !isAddress(known))
  const hosts = [...new Set([...(reached === null ? [] : [reached]), ...told, ...names])]
  return (hosts.length > 0 ? hosts : [...kept]).slice(0, MAX_HOSTS)
}

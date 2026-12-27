/**
 * What a computer and a relay say to each other.
 *
 * Every connection to a relay starts with a TLS ClientHello, whose server
 * name, which is not encrypted, says what it is for:
 *
 * - `RELAY_SERVER_NAME`: a computer that runs Hoot wants the relay itself.
 *   The two speak TLS 1.3, in which the computer shows the certificate it
 *   shows its paired devices too: that is who it is. Then they send each
 *   other lines of JSON (see the messages below).
 * - `computerServerName(…)`: a phone or another computer wants the computer
 *   of that name. The relay joins the connection to one the computer opens
 *   for it, and passes on what comes as it is: the two devices speak TLS
 *   with each other, and check each other's certificates, as they do on a
 *   local network.
 *
 * A computer keeps one connection open, on which it registered. For each
 * call the relay tells it of there, it opens another one, answers the call
 * on it, and from the next byte on that connection is the caller's.
 *
 * Relays and Hoots are updated apart from each other: what one does not know
 * in the other's messages it passes over.
 */

export const RELAY_PROTOCOL_VERSION = 1

/** The port a relay listens on, unless told another: the one after those a Hoot takes for itself. */
export const DEFAULT_RELAY_PORT = 4678

/** The ALPN protocol of a computer's connections to a relay. */
export const RELAY_PROTOCOL = 'hoot-relay'

/** The server name that asks for the relay itself. */
export const RELAY_SERVER_NAME = 'relay.hoot'

/**
 * The server name that asks a relay for a computer, by the SHA-256
 * fingerprint of its certificate, in lowercase hex. Half of the fingerprint
 * is as much as a part of a server name can hold, and no one can make a
 * certificate that has the same half.
 */
export function computerServerName(fingerprint: string): string {
  return `${fingerprint.slice(0, 32)}.hoot`
}

/**
 * How often a computer sends a `ping` on the connection it registered on. A
 * relay from which nothing came since the last one is gone.
 */
export const RELAY_PING_INTERVAL_MS = 25_000

/** How long a relay hears nothing on it before it takes the computer for gone. */
export const RELAY_SILENCE_MS = 80_000

/** The longest line either sends, in bytes. */
export const MAX_RELAY_LINE = 4_096

/** What a computer sends. The first line of a connection is one of the first two. */
export type ComputerMessage =
  /** Calls for this computer are to be told on this connection, and on no earlier one. */
  | { type: 'register'; version: number }
  /** This connection is for the call of that id: what follows the line is for the caller. */
  | { type: 'answer'; call: string }
  | { type: 'ping' }

/** What a relay sends, on the connection a computer registered on. */
export type RelayMessage =
  | { type: 'registered'; version: number }
  /** Someone at that IP address calls the computer. */
  | { type: 'call'; call: string; address: string }
  | { type: 'pong' }
  /** The computer registered on another connection since, and this one ends. */
  | { type: 'replaced' }

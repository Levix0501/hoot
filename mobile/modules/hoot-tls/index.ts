import { NativeModule, requireNativeModule } from 'expo'

/**
 * The phone's TLS, which the protocol between Hoots needs and React Native
 * does not have: TLS 1.3 with the phone's own certificate, the computer's
 * checked by its fingerprint, no session resumption, an ALPN protocol, and
 * the channel binding of the TLS exporter. Over a connection go lines, each
 * a message of JSON; what comes is split into lines here.
 *
 * Bytes go in and out in base64.
 */

/** Why a connection could not be opened (see `OpenError` in `src/remote/channel.ts`). */
export type NativeOpenError =
  | 'unreachable'
  | 'not-sharing'
  | 'not-hoot'
  | 'wrong-computer'
  | 'local-network'

export type NativeOpened =
  | {
      ok: true
      /** The connection's id, by which the functions below take it. */
      id: string
      /** The SHA-256 fingerprint of the computer's certificate, in lowercase hex. */
      fingerprint: string
      /** 32 bytes of the exporter with the label `EXPORTER-Channel-Binding`. */
      binding: string
    }
  | { ok: false; error: NativeOpenError }

type HootTlsEvents = {
  /** A line came on a connection, without its newline. */
  onLine(event: { id: string; line: string }): void
  /** A connection closed, from either end; nothing comes on it any more. */
  onClose(event: { id: string }): void
}

declare class HootTlsModule extends NativeModule<HootTlsEvents> {
  /**
   * The phone's key, made the first time: its public point, uncompressed;
   * and the certificate made of it, once one is set.
   */
  identity(): Promise<{ publicKey: string; certificate?: string | null }>
  /** An ECDSA signature by the key over the SHA-256 of `data`, in DER. */
  sign(data: string): Promise<string>
  /** Keeps the certificate of the key, which the phone shows from then on. */
  setCertificate(der: string): Promise<void>
  /** Forgets the key and its certificate: the next `identity` makes a new one. */
  resetIdentity(): Promise<void>
  /**
   * Opens a connection of the ALPN protocol `alpn`, with the phone's
   * certificate; with `fingerprint`, the computer must show the certificate
   * of it; with `serverName`, that is the server name asked for, rather than
   * the host's. Nothing is read until `startReading`.
   */
  connect(options: {
    host: string
    port: number
    alpn: string
    fingerprint: string | null
    serverName: string | null
  }): Promise<NativeOpened>
  /** Starts giving the lines that come, once the listener for them is set. */
  startReading(id: string): void
  /** Sends a line; a newline is put after it. */
  send(id: string, line: string): void
  /** The longest line, in UTF-8 bytes, that may come; a longer one closes the connection. */
  setMaxLine(id: string, bytes: number): void
  close(id: string): void
}

export default requireNativeModule<HootTlsModule>('HootTls')

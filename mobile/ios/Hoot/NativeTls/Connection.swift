import CryptoKit
import Foundation
import Network
import Security

/** How long reaching the computer and the handshake may take. */
private let connectTimeout: TimeInterval = 10

/** How much may wait to be sent before the computer is taken for stuck (see the desktop's `lines.ts`). */
private let maxUnsent = 128 * 1024 * 1024

/** A buffer that grew past this for a long line is let go once the line is read. */
private let keptBuffer = 1024 * 1024

/** What a connection tells: a line that came, and that it closed. */
struct ConnectionEvents {
  let line: (String, String) -> Void
  let closed: (String) -> Void
}

enum Opened {
  case success(Connection, fingerprint: String, binding: Data)
  case failure(String)
}

/** What the handshake learns, on the connection's queue. */
private final class Handshake {
  var seen: String?
  var wrongComputer = false
  var finished = false
}

/** The SHA-256 of `data`, in lowercase hex. */
func sha256Hex(_ data: Data) -> String {
  SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

/**
 * A TLS connection to a computer, over which lines go both ways. Everything
 * of it happens on its own queue.
 */
final class Connection {
  let id: String
  private let connection: NWConnection
  private let queue: DispatchQueue
  private let events: ConnectionEvents
  private var buffer = Data()
  private var maxLine = 4096
  private var unsent = 0
  private var reading = false
  private var closed = false

  private init(id: String, connection: NWConnection, queue: DispatchQueue, events: ConnectionEvents) {
    self.id = id
    self.connection = connection
    self.queue = queue
    self.events = events
  }

  func startReading() {
    queue.async {
      guard !self.closed, !self.reading else { return }
      self.reading = true
      self.receive()
    }
  }

  func setMaxLine(_ bytes: Int) {
    queue.async { self.maxLine = bytes }
  }

  /** Sends a line, with a newline after it, unless the connection closed. */
  func send(_ line: String) {
    var data = Data(line.utf8)
    data.append(0x0A)
    queue.async { [self] in
      guard !self.closed else { return }
      self.unsent += data.count
      if self.unsent > maxUnsent {
        self.closeOnQueue()
        return
      }
      self.connection.send(
        content: data,
        completion: .contentProcessed { [weak self] error in
          guard let self else { return }
          self.unsent -= data.count
          if error != nil { self.closeOnQueue() }
        })
    }
  }

  func close() {
    queue.async { self.closeOnQueue() }
  }

  private func closeOnQueue() {
    guard !closed else { return }
    closed = true
    connection.cancel()
    events.closed(id)
  }

  private func receive() {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
      [weak self] data, _, isComplete, error in
      guard let self, !self.closed else { return }
      if let data, !data.isEmpty, !self.take(data) { return }
      if isComplete || error != nil {
        self.closeOnQueue()
        return
      }
      self.receive()
    }
  }

  /** Takes what came: gives each line it ends; false once the connection closed. */
  private func take(_ data: Data) -> Bool {
    var start = data.startIndex
    while let newline = data[start...].firstIndex(of: 0x0A) {
      buffer.append(data[start..<newline])
      start = data.index(after: newline)
      if buffer.count > maxLine {
        closeOnQueue()
        return false
      }
      let line = String(decoding: buffer, as: UTF8.self)
      if buffer.count > keptBuffer { buffer = Data() } else { buffer.removeAll(keepingCapacity: true) }
      events.line(id, line)
      if closed { return false }
    }
    buffer.append(data[start...])
    if buffer.count > maxLine {
      closeOnQueue()
      return false
    }
    return true
  }

  /**
   * Opens a TLS 1.3 connection of the ALPN protocol `alpn` with the phone's
   * identity. With `expected`, the computer must show the certificate of
   * that fingerprint, or the handshake ends before the phone shows its own.
   * With `serverName`, that is asked for rather than the host, as a relay
   * takes the name of the computer it is to reach.
   */
  static func open(
    id: String,
    host: String,
    port: Int,
    alpn: String,
    expected: String?,
    serverName: String?,
    identity: SecIdentity,
    events: ConnectionEvents,
    completion: @escaping (Opened) -> Void
  ) {
    guard let nwPort = NWEndpoint.Port(rawValue: UInt16(clamping: port)), port > 0, port < 65536,
      let localIdentity = sec_identity_create(identity)
    else {
      completion(.failure("unreachable"))
      return
    }
    let queue = DispatchQueue(label: "dev.hootcode.tls.\(id)")
    let handshake = Handshake()

    let tls = NWProtocolTLS.Options()
    let options = tls.securityProtocolOptions
    sec_protocol_options_set_min_tls_protocol_version(options, .TLSv13)
    sec_protocol_options_set_max_tls_protocol_version(options, .TLSv13)
    sec_protocol_options_add_tls_application_protocol(options, alpn)
    if let serverName { sec_protocol_options_set_tls_server_name(options, serverName) }
    // No session to resume: a resumed connection shows no certificates to check.
    sec_protocol_options_set_tls_resumption_enabled(options, false)
    sec_protocol_options_set_tls_tickets_enabled(options, false)
    sec_protocol_options_set_local_identity(options, localIdentity)
    // Computers trust each other by fingerprint, not by who signed; the
    // handshake still checks that the computer has the certificate's key.
    sec_protocol_options_set_verify_block(
      options,
      { _, trust, complete in
        let trustRef = sec_trust_copy_ref(trust).takeRetainedValue()
        guard let chain = SecTrustCopyCertificateChain(trustRef) as? [SecCertificate],
          let leaf = chain.first
        else {
          complete(false)
          return
        }
        let fingerprint = sha256Hex(SecCertificateCopyData(leaf) as Data)
        handshake.seen = fingerprint
        if let expected, expected != fingerprint {
          handshake.wrongComputer = true
          complete(false)
          return
        }
        complete(true)
      }, queue)

    let tcp = NWProtocolTCP.Options()
    tcp.connectionTimeout = Int(connectTimeout)
    tcp.noDelay = true
    let parameters = NWParameters(tls: tls, tcp: tcp)
    let connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: parameters)

    let finish: (Opened) -> Void = { opened in
      guard !handshake.finished else { return }
      handshake.finished = true
      if case .failure = opened { connection.cancel() }
      completion(opened)
    }
    var opened: Connection?
    connection.stateUpdateHandler = { state in
      switch state {
      case .ready:
        guard !handshake.finished else { return }
        guard
          let metadata = connection.metadata(definition: NWProtocolTLS.definition)
            as? NWProtocolTLS.Metadata
        else {
          finish(.failure("not-hoot"))
          return
        }
        let security = metadata.securityProtocolMetadata
        guard let negotiated = sec_protocol_metadata_get_negotiated_protocol(security),
          String(cString: negotiated) == alpn, let fingerprint = handshake.seen
        else {
          finish(.failure("not-hoot"))
          return
        }
        let label = "EXPORTER-Channel-Binding"
        let secret = label.withCString {
          sec_protocol_metadata_create_secret(security, label.utf8.count, $0, 32)
        }
        guard let secret else {
          finish(.failure("not-hoot"))
          return
        }
        let binding = Data(secret as DispatchData)
        guard binding.count == 32 else {
          finish(.failure("not-hoot"))
          return
        }
        let link = Connection(id: id, connection: connection, queue: queue, events: events)
        opened = link
        finish(.success(link, fingerprint: fingerprint, binding: binding))
      case .waiting(let error):
        // Waiting for a way to the computer, which may never come: the phone tries again itself.
        if connection.currentPath?.unsatisfiedReason == .localNetworkDenied {
          finish(.failure("local-network"))
        } else {
          finish(.failure(Connection.failure(of: error, handshake)))
        }
      case .failed(let error):
        if handshake.finished {
          opened?.closeOnQueue()
        } else {
          finish(.failure(Connection.failure(of: error, handshake)))
        }
      case .cancelled:
        connection.stateUpdateHandler = nil
        if handshake.finished {
          opened?.closeOnQueue()
        } else {
          finish(.failure("unreachable"))
        }
      default:
        break
      }
    }
    queue.asyncAfter(deadline: .now() + connectTimeout + 1) {
      finish(.failure("unreachable"))
    }
    connection.start(queue: queue)
  }

  private static func failure(of error: NWError, _ handshake: Handshake) -> String {
    if handshake.wrongComputer { return "wrong-computer" }
    switch error {
    case .posix(let code):
      return code == .ECONNREFUSED ? "not-sharing" : "unreachable"
    case .tls:
      return "not-hoot"
    case .dns:
      return "unreachable"
    default:
      return "unreachable"
    }
  }
}

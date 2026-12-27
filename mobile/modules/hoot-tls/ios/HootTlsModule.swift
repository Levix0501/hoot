import ExpoModulesCore
import Foundation

struct ConnectOptions: Record {
  @Field var host: String = ""
  @Field var port: Int = 0
  @Field var alpn: String = ""
  @Field var fingerprint: String? = nil
  @Field var serverName: String? = nil
}

/** The connections open, by id, from any thread. */
private final class Connections {
  private var byId: [String: Connection] = [:]
  private let lock = NSLock()

  func get(_ id: String) -> Connection? {
    lock.lock()
    defer { lock.unlock() }
    return byId[id]
  }

  func set(_ id: String, _ connection: Connection?) {
    lock.lock()
    defer { lock.unlock() }
    byId[id] = connection
  }

  func all() -> [Connection] {
    lock.lock()
    defer { lock.unlock() }
    return Array(byId.values)
  }
}

/** The phone's TLS for the protocol between Hoots; see `index.ts`. */
public final class HootTlsModule: Module {
  private let connections = Connections()

  public func definition() -> ModuleDefinition {
    Name("HootTls")

    Events("onLine", "onClose")

    AsyncFunction("identity") { () throws -> [String: Any] in
      let publicKey = try Identity.publicPoint()
      var identity: [String: Any] = ["publicKey": publicKey.base64EncodedString()]
      if let certificate = try Identity.certificate() {
        identity["certificate"] = certificate.base64EncodedString()
      }
      return identity
    }

    AsyncFunction("sign") { (data: String) throws -> String in
      try Identity.sign(try Self.decode(data)).base64EncodedString()
    }

    AsyncFunction("setCertificate") { (der: String) throws in
      try Identity.setCertificate(try Self.decode(der))
    }

    AsyncFunction("resetIdentity") {
      Identity.reset()
    }

    AsyncFunction("connect") { [self] (options: ConnectOptions, promise: Promise) in
      let identity: SecIdentity
      do {
        identity = try Identity.secIdentity()
      } catch {
        promise.reject("ERR_HOOT_TLS", String(describing: error))
        return
      }
      let id = UUID().uuidString
      let events = ConnectionEvents(
        line: { [weak self] id, line in
          self?.sendEvent("onLine", ["id": id, "line": line])
        },
        closed: { [weak self] id in
          self?.connections.set(id, nil)
          self?.sendEvent("onClose", ["id": id])
        })
      Connection.open(
        id: id, host: options.host, port: options.port, alpn: options.alpn,
        expected: options.fingerprint, serverName: options.serverName, identity: identity,
        events: events
      ) { [weak self] opened in
        switch opened {
        case .success(let connection, let fingerprint, let binding):
          self?.connections.set(id, connection)
          promise.resolve([
            "ok": true,
            "id": id,
            "fingerprint": fingerprint,
            "binding": binding.base64EncodedString(),
          ])
        case .failure(let error):
          promise.resolve(["ok": false, "error": error])
        }
      }
    }

    Function("startReading") { (id: String) in
      self.connections.get(id)?.startReading()
    }

    Function("send") { (id: String, line: String) in
      self.connections.get(id)?.send(line)
    }

    Function("setMaxLine") { (id: String, bytes: Int) in
      self.connections.get(id)?.setMaxLine(bytes)
    }

    Function("close") { (id: String) in
      self.connections.get(id)?.close()
    }

    OnDestroy {
      for connection in self.connections.all() { connection.close() }
    }
  }

  private static func decode(_ text: String) throws -> Data {
    guard let data = Data(base64Encoded: text) else { throw IdentityError.invalidCertificate }
    return data
  }
}

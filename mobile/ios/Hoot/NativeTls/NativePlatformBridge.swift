import Foundation
import Network
import Security
import UIKit

/// The native TLS connection as the Rust core's `NativeTlsChannel`.
final class NativeTlsChannelHandle: NativeTlsChannel, @unchecked Sendable {
    private let connection: Connection

    init(_ connection: Connection) {
        self.connection = connection
    }

    func startReading() {
        connection.startReading()
    }

    func setMaxLine(maxBytes: UInt32) {
        connection.setMaxLine(Int(maxBytes))
    }

    func sendLine(line: String) {
        connection.send(line)
    }

    func closeConnection() {
        connection.close()
    }
}

/// What the Rust core asks of the phone: its keychain identity and its TLS.
final class NativePlatformBridge: NativePlatform, @unchecked Sendable {
    private let deviceNameValue: String

    init() {
        if Thread.isMainThread {
            deviceNameValue = UIDevice.current.name
        } else {
            deviceNameValue = "iPhone"
        }
    }

    func identitySnapshot() throws -> IdentitySnapshot {
        do {
            let point = try Identity.publicPoint()
            let certificate = try Identity.certificate()
            return IdentitySnapshot(publicKey: point, certificateDer: certificate)
        } catch {
            throw PlatformError.Failed(message: String(describing: error))
        }
    }

    func signIdentity(tbsDer: Data) throws -> Data {
        do {
            return try Identity.sign(tbsDer)
        } catch {
            throw PlatformError.Failed(message: String(describing: error))
        }
    }

    func storeCertificate(der: Data) throws {
        do {
            try Identity.setCertificate(der)
        } catch {
            throw PlatformError.Failed(message: String(describing: error))
        }
    }

    func resetIdentity() throws {
        Identity.reset()
    }

    func openTls(request: TlsOpenRequest, listener: TlsChannelListener) async -> TlsOpenOutcome {
        let identity: SecIdentity
        do {
            identity = try Identity.secIdentity()
        } catch {
            return .failed(error: .unreachable)
        }
        let id = UUID().uuidString
        let events = ConnectionEvents(
            line: { _, line in listener.onLine(line: line) },
            closed: { _ in listener.onClosed() }
        )
        return await withCheckedContinuation { continuation in
            Connection.open(
                id: id,
                host: request.host,
                port: Int(request.port),
                alpn: request.alpn,
                expected: request.expectedFingerprint,
                serverName: request.serverName,
                identity: identity,
                events: events
            ) { opened in
                switch opened {
                case .success(let connection, let fingerprint, let binding):
                    continuation.resume(
                        returning: .opened(
                            channel: NativeTlsChannelHandle(connection),
                            fingerprint: fingerprint,
                            binding: binding
                        ))
                case .failure(let error):
                    continuation.resume(returning: .failed(error: Self.error(named: error)))
                }
            }
        }
    }

    private static func error(named text: String) -> TlsOpenError {
        switch text {
        case "not-sharing": return .notSharing
        case "not-hoot": return .notHoot
        case "wrong-computer": return .wrongComputer
        case "local-network": return .localNetwork
        default: return .unreachable
        }
    }

    func storageDir() -> String {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].path
    }

    func deviceName() -> String {
        deviceNameValue
    }

    func preferredLocales() -> [String] {
        Locale.preferredLanguages
    }
}

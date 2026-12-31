import CryptoKit
import Network
import Security
import XCTest

@testable import Hoot

private final class TestObserver: HootObserver, @unchecked Sendable {
    func onInvalidations(events: [UiInvalidation]) {}
}

/// Creates the identity's key and certificate through the Rust core, if not there yet.
private func ensureCertificate() async throws -> Data {
    if let certificate = try Identity.certificate() {
        return certificate
    }
    let engine = HootEngine(platform: NativePlatformBridge(), observer: TestObserver())
    // Pairing computes the phone's fingerprint first, which builds and stores the certificate.
    _ = await engine.pairByAddress(address: "127.0.0.1:9", code: "000000")
    guard let certificate = try Identity.certificate() else {
        throw IdentityError.noCertificate
    }
    return certificate
}

final class NativeTlsTests: XCTestCase {
    override func setUp() {
        super.setUp()
        Identity.reset()
    }

    func testIdentityKeyAndSignature() throws {
        let point = try Identity.publicPoint()
        XCTAssertEqual(point.count, 65)
        XCTAssertEqual(point.first, 0x04)
        XCTAssertEqual(try Identity.publicPoint(), point)

        let message = Data("hoot identity".utf8)
        let signature = try Identity.sign(message)

        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPublic,
            kSecAttrKeySizeInBits as String: 256,
        ]
        var error: Unmanaged<CFError>?
        guard
            let publicKey = SecKeyCreateWithData(
                point as CFData, attributes as CFDictionary, &error)
        else {
            throw error!.takeRetainedValue() as Error
        }
        XCTAssertTrue(
            SecKeyVerifySignature(
                publicKey,
                .ecdsaSignatureMessageX962SHA256,
                message as CFData,
                signature as CFData,
                &error
            )
        )
    }

    func testCertificateIsStoredAndOfTheKey() async throws {
        let point = try Identity.publicPoint()
        let certificate = try await ensureCertificate()
        XCTAssertFalse(certificate.isEmpty)

        guard let parsed = SecCertificateCreateWithData(nil, certificate as CFData) else {
            XCTFail("The stored certificate is not DER.")
            return
        }
        guard let certificateKey = SecCertificateCopyKey(parsed) else {
            XCTFail("The certificate has no key.")
            return
        }
        var error: Unmanaged<CFError>?
        let certificatePoint = SecKeyCopyExternalRepresentation(certificateKey, &error) as Data?
        XCTAssertEqual(certificatePoint, point)

        // Storing the same certificate again succeeds; an unrelated one is refused.
        try Identity.setCertificate(certificate)
        XCTAssertEqual(try Identity.certificate(), certificate)
        XCTAssertThrowsError(try Identity.setCertificate(Data([0x30, 0x00])))
    }

    func testPairingToAClosedPortReportsWhy() async throws {
        let engine = HootEngine(platform: NativePlatformBridge(), observer: TestObserver())
        let outcome = await engine.pairByAddress(address: "127.0.0.1:9", code: "000000")
        switch outcome {
        case .failed(let error, let address):
            XCTAssertEqual(address, "127.0.0.1:9")
            XCTAssertTrue(
                ["unreachable", "not-sharing", "local-network"].contains(error),
                "unexpected failure: \(error)"
            )
        case .ok:
            XCTFail("Nothing listens on the port.")
        }
        XCTAssertNotNil(try Identity.certificate())
    }

    func testLoopbackTls13WithChannelBinding() async throws {
        let certificate = try await ensureCertificate()
        let fingerprint = sha256Hex(certificate)
        let identity = try Identity.secIdentity()

        let queue = DispatchQueue(label: "dev.hootcode.mobile.tests.tls")
        let listenerTls = NWProtocolTLS.Options()
        let listenerSecurity = listenerTls.securityProtocolOptions
        sec_protocol_options_set_min_tls_protocol_version(listenerSecurity, .TLSv13)
        sec_protocol_options_set_max_tls_protocol_version(listenerSecurity, .TLSv13)
        sec_protocol_options_add_tls_application_protocol(listenerSecurity, "hoot")
        sec_protocol_options_set_tls_resumption_enabled(listenerSecurity, false)
        sec_protocol_options_set_tls_tickets_enabled(listenerSecurity, false)
        if let local = sec_identity_create(identity) {
            sec_protocol_options_set_local_identity(listenerSecurity, local)
        }
        sec_protocol_options_set_verify_block(
            listenerSecurity,
            { _, _, complete in complete(true) },
            queue
        )
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let parameters = NWParameters(tls: listenerTls, tcp: tcp)
        let listener = try NWListener(using: parameters)

        let ready = expectation(description: "listener ready")
        let lineReceived = expectation(description: "client received a line")
        let openedExpectation = expectation(description: "client opened")

        final class Box: @unchecked Sendable {
            var line: String?
            var opened: (fingerprint: String, binding: Data)?
            var failure: String?
            var connection: Connection?
        }
        let box = Box()

        listener.stateUpdateHandler = { state in
            switch state {
            case .ready:
                ready.fulfill()
            case .failed:
                ready.fulfill()
            default:
                break
            }
        }
        listener.newConnectionHandler = { connection in
            connection.stateUpdateHandler = { state in
                if case .ready = state {
                    connection.send(
                        content: Data("{\"type\":\"hi\"}\n".utf8),
                        completion: .contentProcessed { _ in }
                    )
                }
            }
            connection.start(queue: queue)
        }
        listener.start(queue: queue)
        await fulfillment(of: [ready], timeout: 5)
        guard let port = listener.port else {
            XCTFail("The listener has no port.")
            return
        }

        let events = ConnectionEvents(
            line: { _, line in
                box.line = line
                lineReceived.fulfill()
            },
            closed: { _ in }
        )
        Connection.open(
            id: "loopback",
            host: "127.0.0.1",
            port: Int(port.rawValue),
            alpn: "hoot",
            expected: fingerprint,
            serverName: nil,
            identity: identity,
            events: events
        ) { opened in
            switch opened {
            case .success(let connection, let seen, let binding):
                box.opened = (seen, binding)
                box.connection = connection
                connection.startReading()
            case .failure(let error):
                box.failure = error
            }
            openedExpectation.fulfill()
        }
        await fulfillment(of: [openedExpectation], timeout: 10)
        XCTAssertNil(box.failure, "TLS open failed: \(box.failure ?? "")")
        XCTAssertEqual(box.opened?.fingerprint, fingerprint)
        XCTAssertEqual(box.opened?.binding.count, 32)
        await fulfillment(of: [lineReceived], timeout: 10)
        XCTAssertEqual(box.line, "{\"type\":\"hi\"}")
        box.connection?.close()
        listener.cancel()

        // Pinning refuses another computer before the phone shows its certificate.
        let second = try NWListener(using: parameters)
        let secondReady = expectation(description: "second listener ready")
        second.stateUpdateHandler = { state in
            if case .ready = state { secondReady.fulfill() }
        }
        second.newConnectionHandler = { connection in
            connection.start(queue: queue)
        }
        second.start(queue: queue)
        await fulfillment(of: [secondReady], timeout: 5)
        guard let secondPort = second.port else { return }
        let refused = expectation(description: "wrong computer refused")
        let wrong = String(repeating: "0", count: 64)
        Connection.open(
            id: "pinned",
            host: "127.0.0.1",
            port: Int(secondPort.rawValue),
            alpn: "hoot",
            expected: wrong,
            serverName: nil,
            identity: identity,
            events: events
        ) { opened in
            if case .failure(let error) = opened {
                XCTAssertEqual(error, "wrong-computer")
            } else {
                XCTFail("Another certificate was accepted.")
            }
            refused.fulfill()
        }
        await fulfillment(of: [refused], timeout: 10)
        second.cancel()
    }
}

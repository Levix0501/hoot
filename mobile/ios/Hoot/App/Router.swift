import Foundation
import Observation

/// A pairing sheet's reason to show: a link opened from outside, or a known address.
struct PairRequest: Identifiable {
    let id = UUID()
    var link: String?
    var address: String?
}

/// Navigation and the sheets that pair the phone.
@MainActor
@Observable
final class Router {
    enum Route: Hashable {
        case connect(address: String?)
        case session(computerId: String, sessionId: String)
    }

    var path: [Route] = []
    var pairRequest: PairRequest?
    var scanOpen = false

    func pushSession(computerId: String, sessionId: String) {
        path.append(.session(computerId: computerId, sessionId: sessionId))
    }

    func pushConnect(address: String? = nil) {
        path.append(.connect(address: address))
    }

    func pop() {
        if !path.isEmpty {
            path.removeLast()
        }
    }

    /// Dismisses everything to the root, where the paired computer shows.
    func dismissAll() {
        path.removeAll()
        pairRequest = nil
        scanOpen = false
    }

    /// Opens a pairing link from outside: the sheet is filled in, never submits by itself.
    func handle(url: URL) {
        guard url.scheme == "hoot", url.host == "pair" else { return }
        scanOpen = false
        pairRequest = PairRequest(link: url.absoluteString)
    }
}

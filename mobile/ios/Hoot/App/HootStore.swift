import Foundation
import Observation

struct AlertItem: Identifiable {
    let id = UUID()
    let title: String
    let message: String?
}

/// A list of choices shown as an action sheet from anywhere in the app.
struct ChoiceRequest: Identifiable {
    let id = UUID()
    let options: [String]
    let pick: (Int) -> Void
}

@MainActor
private final class StoreBox: @unchecked Sendable {
    weak var store: HootStore?
}

/// Receives the Rust core's notifications on a worker thread and hands them to the store.
private final class ObserverProxy: HootObserver, @unchecked Sendable {
    private let box: StoreBox

    init(box: StoreBox) {
        self.box = box
    }

    func onInvalidations(events: [UiInvalidation]) {
        let box = self.box
        Task { @MainActor in
            box.store?.handle(events)
        }
    }
}

/// The bridge over the Rust engine: snapshots the screens show, and the actions they take.
@MainActor
@Observable
final class HootStore {
    let platform: NativePlatformBridge
    let engine: HootEngine
    var app: AppSnapshot
    /// Bumped whenever the engine says something changed, so screens pull fresh snapshots.
    var tick: Int = 0
    var alertItem: AlertItem?
    var choices: ChoiceRequest?

    private let box: StoreBox
    private let observer: ObserverProxy

    init() {
        let box = StoreBox()
        let platform = NativePlatformBridge()
        let observer = ObserverProxy(box: box)
        let engine = HootEngine(platform: platform, observer: observer)
        self.box = box
        self.platform = platform
        self.observer = observer
        self.engine = engine
        self.app = engine.appSnapshot()
        box.store = self
    }

    fileprivate func handle(_ events: [UiInvalidation]) {
        for event in events {
            switch event {
            case .alert(let title, let message):
                alertItem = AlertItem(title: title, message: message)
            case .app:
                app = engine.appSnapshot()
            default:
                break
            }
        }
        tick &+= 1
    }

    /// The localization key's text in the current language.
    func t(_ key: String) -> String {
        engine.text(key: key)
    }

    func tf(_ key: String, _ args: [String]) -> String {
        engine.formatText(key: key, args: args)
    }

    func tc(_ key: String, _ count: Int) -> String {
        engine.countText(key: key, count: Double(count))
    }

    func presentChoices(_ options: [String], _ pick: @escaping (Int) -> Void) {
        choices = ChoiceRequest(options: options, pick: pick)
    }
}

/// A timed value that goes on: `base` milliseconds plus the time since `since`.
@MainActor
@Observable
final class LiveElapsed {
    var now = Date()
    private var timer: Timer?

    func start(since: Double?, every: TimeInterval) {
        stop()
        guard since != nil else { return }
        let timer = Timer.scheduledTimer(withTimeInterval: every, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.now = Date() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    func stop() {
        timer?.invalidate()
        timer = nil
    }

    func elapsed(base: Double, since: Double?) -> Double {
        guard let since else { return base }
        let nowMs = now.timeIntervalSince1970 * 1000
        return base + max(0, nowMs - since)
    }
}

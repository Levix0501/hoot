import SwiftUI
import Observation

/// Why a pairing failed, with the address the user knows the computer by.
struct PairingProblem {
    let error: String
    let address: String
}

/// Pairs with one computer at a time, and shows what came of it.
@MainActor
@Observable
final class PairingModel {
    var pairing = false
    var problem: PairingProblem?
    private var busy = false

    /// Pairs as `start` does, unless it is pairing already. Dismisses on success;
    /// returns the error otherwise.
    func run(router: Router, start: @escaping () async -> PairOutcome) async -> String? {
        if busy { return nil }
        busy = true
        pairing = true
        problem = nil
        let result = await start()
        busy = false
        pairing = false
        switch result {
        case .ok:
            router.dismissAll()
            return nil
        case .failed(let error, let address):
            problem = PairingProblem(error: error, address: address)
            return error
        }
    }

    func setProblem(_ problem: PairingProblem?) {
        self.problem = problem
    }
}

/// The one thing to do on a page, across its foot.
struct PillButton: View {
    let label: String
    var icon: String?
    var disabled = false
    var busy = false
    let action: () -> Void

    var body: some View {
        Button {
            action()
        } label: {
            HStack(spacing: 10) {
                if busy {
                    SpinnerView(size: 20, color: Theme.background)
                } else {
                    if let icon {
                        IconView(name: icon, size: 22, color: Theme.background)
                    }
                    Text(label)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Theme.background)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 52)
            .padding(.horizontal, 24)
            .padding(.vertical, 8)
            .background(Theme.foreground, in: Capsule())
            .opacity(disabled ? 0.3 : 1)
            .contentShape(Capsule())
        }
        .buttonStyle(PressableStyle(opacity: 0.8))
        .disabled(disabled || busy)
    }
}

/// Another way than the page's own, under its button.
struct OtherWayButton: View {
    let label: String
    var disabled = false
    let action: () -> Void

    var body: some View {
        Button {
            action()
        } label: {
            Text(label)
                .font(.system(size: 16, weight: .medium))
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle(opacity: 0.5))
        .disabled(disabled)
    }
}

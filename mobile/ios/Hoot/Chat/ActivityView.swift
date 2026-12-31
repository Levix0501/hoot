import SwiftUI

/// The footer at the end of the conversation: what the agent is at, with how
/// long its turn takes, or how the turn that is over ended.
struct ActivityView: View {
    let activity: UiActivity
    @Environment(HootStore.self) private var store
    @State private var elapsed = LiveElapsed()

    var body: some View {
        switch activity {
        case .none:
            EmptyView()
        case .ended(let text):
            HStack {
                Text(text)
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
            }
            .padding(.vertical, 4)
            .frame(minHeight: 24)
            .frame(maxWidth: .infinity, alignment: .leading)
        case .doing(let spinner, let waiting, let text, let known, let timeMs, let timeSince):
            let value = timeSince != nil ? elapsed.elapsed(base: timeMs, since: timeSince) : timeMs
            let prefix = known ? store.engine.durationText(ms: value) + " · " : ""
            HStack(spacing: 6) {
                if spinner {
                    SpinnerView(size: 11, color: Theme.muted)
                }
                Text(prefix + text)
                    .font(.system(size: 12.5))
                    .foregroundStyle(waiting ? Theme.amber : Theme.muted)
            }
            .padding(.vertical, 4)
            .frame(minHeight: 24)
            .frame(maxWidth: .infinity, alignment: .leading)
            .task(id: "\(known)|\(timeSince ?? -1)") {
                if known, timeSince != nil {
                    elapsed.start(since: timeSince, every: 1.0)
                } else {
                    elapsed.stop()
                }
            }
            .onDisappear { elapsed.stop() }
        }
    }
}

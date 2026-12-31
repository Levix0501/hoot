import SwiftUI

/// Starts a session of one of the computer's coding agents in a project's own
/// folder or one of its worktrees, its default agent first.
struct NewSessionSheet: View {
    let request: NewSessionRequest
    @Environment(HootStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var starting: String?
    @State private var failed: AlertItem?

    private func start(_ agent: UiAgent) {
        guard starting == nil else { return }
        starting = agent.id
        Task {
            let result = await store.engine.newSession(
                computerId: request.computerId,
                root: request.root,
                worktreePath: request.worktreePath,
                agentId: agent.id
            )
            starting = nil
            switch result {
            case .ok(let sessionId):
                if request.fromTabs {
                    request.onStarted?(sessionId)
                    dismiss()
                } else {
                    dismiss()
                    request.onPresented?(sessionId)
                }
            case .failed(let message):
                failed = AlertItem(
                    title: store.t("common.couldNotStartSession"),
                    message: message
                )
            }
        }
    }

    var body: some View {
        let _ = store.tick
        let snapshot = store.engine.newSessionSnapshot(computerId: request.computerId)
        NavigationStack {
            Group {
                if snapshot == nil || snapshot?.loading == true {
                    SpinnerView(size: 16, color: Theme.muted)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
                } else if let snap = snapshot, snap.agents.isEmpty {
                    Text(snap.emptyText)
                        .font(.system(size: 14))
                        .lineSpacing(6)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(Theme.muted)
                        .padding(.horizontal, 32)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
                } else if let snap = snapshot {
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(Array(snap.agents.enumerated()), id: \.offset) { _, agent in
                                Button {
                                    start(agent)
                                } label: {
                                    HStack(spacing: 10) {
                                        AgentIconView(toolId: agent.harness, size: 16)
                                        Text(agent.title)
                                            .font(.system(size: 15))
                                            .foregroundStyle(Theme.foreground)
                                            .lineLimit(1)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        if starting == agent.id {
                                            SpinnerView(size: 16, color: Theme.muted)
                                        }
                                    }
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 12)
                                    .frame(minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(PressableStyle(background: Theme.accent))
                            }
                        }
                        .padding(.top, 8)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.background)
            .navigationTitle(store.t("common.newSession"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .alert(item: $failed) { alert in
            Alert(
                title: Text(alert.title),
                message: alert.message.map { Text($0) },
                dismissButton: .default(Text("OK"))
            )
        }
    }
}

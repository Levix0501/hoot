import SwiftUI

private struct BranchView: View {
    let branch: String

    var body: some View {
        if !branch.isEmpty {
            HStack(spacing: 3) {
                IconView(name: "git-branch", size: 12, color: Theme.muted)
                Text(branch)
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
            }
        }
    }
}

private struct SessionTabView: View {
    let tab: UiSessionTab
    let onTap: () -> Void

    var body: some View {
        let closed = tab.state == nil
        Button(action: onTap) {
            HStack(spacing: 6) {
                AgentIconView(toolId: tab.toolId, size: 14, dim: closed)
                Text(tab.name)
                    .font(.system(size: 13))
                    .foregroundStyle(closed ? Theme.faint : (tab.active ? Theme.foreground : Theme.muted))
                    .lineLimit(1)
                if let state = tab.state {
                    StateLightView(state: state)
                }
            }
            .padding(.horizontal, 10)
            .frame(height: 32)
            .frame(maxWidth: 220)
            .background(tab.active ? Theme.accent : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle(background: Theme.accent, radius: 8))
    }
}

private enum SessionAlert: Identifiable {
    case close(String)
    case message(String, String)

    var id: String {
        switch self {
        case .close(let name): return "close-\(name)"
        case .message(let title, let message): return "message-\(title)-\(message)"
        }
    }
}

/// A session as a chat: the tabs of the sessions of its folder over it, whose
/// name and branch the header shows, and its conversation with the composer.
struct SessionView: View {
    let computerId: String
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router
    @State private var sessionId: String
    @State private var header: SessionHeaderSnapshot?
    @State private var siblings: [String] = []
    @State private var resuming = false
    @State private var checkedGone = false
    @State private var activeAlert: SessionAlert?
    @State private var newSession: NewSessionRequest?

    init(computerId: String, sessionId: String) {
        self.computerId = computerId
        _sessionId = State(initialValue: sessionId)
    }

    private var headerKey: String {
        "\(sessionId)|\(store.tick)"
    }

    private func refresh() {
        let snap = store.engine.sessionHeaderSnapshot(computerId: computerId, sessionId: sessionId)
        header = snap
        if let snap {
            checkedGone = false
            if snap.hasPlace && !snap.siblings.isEmpty {
                siblings = snap.siblings
            }
        } else {
            handleGone()
        }
    }

    private func handleGone() {
        guard !resuming, !checkedGone else { return }
        checkedGone = true
        if let index = siblings.firstIndex(of: sessionId) {
            let next = (index + 1 < siblings.count ? siblings[index + 1] : nil)
                ?? (index > 0 ? siblings[index - 1] : nil)
            if let next, next != sessionId,
                store.engine.sessionHeaderSnapshot(computerId: computerId, sessionId: next) != nil
            {
                sessionId = next
                checkedGone = false
                return
            }
        }
        router.pop()
    }

    private func closeCurrent() {
        let id = sessionId
        Task {
            await store.engine.closeSession(computerId: computerId, sessionId: id)
        }
    }

    private func reopenSaved(_ savedId: String) {
        Task {
            let outcome = await store.engine.openSaved(computerId: computerId, savedId: savedId)
            if let next = outcome.sessionId {
                sessionId = next
            } else {
                activeAlert = .message(store.t("sessions.couldNotOpen"), outcome.message ?? "")
            }
        }
    }

    private func resume() {
        guard !resuming else { return }
        resuming = true
        let current = sessionId
        Task {
            let outcome = await store.engine.resumeSession(
                computerId: computerId,
                sessionId: current
            )
            resuming = false
            if let next = outcome.sessionId {
                sessionId = next
            } else {
                activeAlert = .message(store.t("sessions.couldNotOpen"), outcome.message ?? "")
                if store.engine.sessionHeaderSnapshot(computerId: computerId, sessionId: current) == nil {
                    router.pop()
                }
            }
        }
    }

    private func openNewSession() {
        guard let snap = header, snap.canAddTab, let root = snap.placeRoot else { return }
        let target = sessionId
        newSession = NewSessionRequest(
            computerId: computerId,
            root: root,
            worktreePath: snap.worktreePath,
            fromTabs: true,
            onStarted: { next in
                if sessionId == target {
                    sessionId = next
                }
            },
            onPresented: nil
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            if let snap = header {
                if snap.hasPlace {
                    tabsView(snap)
                }
                ChatView(computerId: computerId, sessionId: sessionId, ended: snap.ended != nil)
                    .id(sessionId)
                if let ended = snap.ended {
                    endedBar(snap, ended)
                }
            } else {
                Color.clear
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.background)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { titleView }
            ToolbarItem(placement: .topBarTrailing) { closeButton }
        }
        .task(id: headerKey) {
            refresh()
        }
        .alert(item: $activeAlert) { alert in
            switch alert {
            case .close(let name):
                return Alert(
                    title: Text(name),
                    primaryButton: .cancel(Text(store.t("common.cancel"))),
                    secondaryButton: .destructive(Text(store.t("common.close"))) {
                        closeCurrent()
                    }
                )
            case .message(let title, let message):
                return Alert(
                    title: Text(title),
                    message: Text(message),
                    dismissButton: .default(Text("OK"))
                )
            }
        }
        .sheet(item: $newSession) { request in
            NewSessionSheet(request: request)
        }
    }

    private var sessionTitle: String {
        header?.sessionName ?? ""
    }

    @ViewBuilder
    private var titleView: some View {
        if let snap = header {
            if snap.hasPlace {
                HStack(spacing: 6) {
                    Text(snap.titleName)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(Theme.foreground)
                        .lineLimit(1)
                    BranchView(branch: snap.branch)
                }
                .frame(maxWidth: 260)
            } else {
                Text(snap.sessionName)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.foreground)
                    .lineLimit(1)
                    .frame(maxWidth: 260)
            }
        }
    }

    @ViewBuilder
    private var closeButton: some View {
        if let snap = header {
            Button {
                if snap.ended != nil {
                    closeCurrent()
                } else {
                    activeAlert = .close(snap.sessionName)
                }
            } label: {
                IconView(name: "x", size: 22, color: Theme.foreground)
                    .padding(2)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!snap.connected)
            .opacity(snap.connected ? 1 : 0.4)
        }
    }

    private func tabsView(_ snap: SessionHeaderSnapshot) -> some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(snap.openTabs, id: \.id) { tab in
                        SessionTabView(tab: tab) {
                            if tab.id != sessionId { sessionId = tab.id }
                        }
                        .id("tab-\(tab.id)")
                    }
                    if snap.canAddTab {
                        Button {
                            openNewSession()
                        } label: {
                            IconView(name: "plus", size: 16, color: Theme.muted)
                                .frame(width: 32, height: 32)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    ForEach(snap.closedTabs, id: \.id) { tab in
                        SessionTabView(tab: tab) {
                            reopenSaved(tab.id)
                        }
                        .id("tab-\(tab.id)")
                    }
                }
                .padding(.horizontal, 8)
                .frame(height: 44)
            }
            .onAppear {
                proxy.scrollTo("tab-\(sessionId)", anchor: .center)
            }
            .onChange(of: sessionId) { _, next in
                withAnimation(nil) {
                    proxy.scrollTo("tab-\(next)", anchor: .center)
                }
            }
        }
        .frame(height: 44)
        .overlay(alignment: .bottom) {
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
        }
    }

    private func endedBar(_ snap: SessionHeaderSnapshot, _ ended: UiEndedBar) -> some View {
        HStack(spacing: 12) {
            Text(ended.text)
                .font(.system(size: 14))
                .foregroundStyle(ended.abnormal ? Theme.destructive : Theme.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            if ended.connected {
                Button {
                    if ended.resumable {
                        resume()
                    } else {
                        closeCurrent()
                    }
                } label: {
                    Text(store.t(ended.resumable ? "sessions.resume" : "common.close"))
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(Theme.foreground)
                        .frame(height: 32)
                        .padding(.horizontal, 14)
                        .overlay(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                        )
                        .contentShape(Rectangle())
                }
                .buttonStyle(PressableStyle(background: Theme.accent, radius: 8))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .overlay(alignment: .top) {
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
        }
    }
}

import SwiftUI

struct NewSessionRequest: Identifiable {
    let id = UUID()
    let computerId: String
    let root: String
    let worktreePath: String?
    let fromTabs: Bool
    var onStarted: ((String) -> Void)?
    var onPresented: ((String) -> Void)?
}

private enum HomeAlert: Identifiable {
    case remove(String)
    case failed(String, String)

    var id: String {
        switch self {
        case .remove(let name): return "remove-\(name)"
        case .failed(let title, let message): return "failed-\(title)-\(message)"
        }
    }
}

/// The paired home: the sessions that need the user, and the projects' folders and worktrees.
struct HomeView: View {
    let computerId: String
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router
    @State private var activeAlert: HomeAlert?
    @State private var newSession: NewSessionRequest?

    var body: some View {
        let _ = store.tick
        let snapshot = store.engine.homeSnapshot(computerId: computerId)
        Group {
            if let snap = snapshot {
                content(snap)
            } else {
                Color.clear
            }
        }
        .background(Theme.background)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                HomeTitleView(
                    store: store,
                    router: router,
                    name: snapshot?.name ?? "",
                    onRemove: {
                        activeAlert = .remove(snapshot?.name ?? "")
                    }
                )
            }
        }
        .alert(item: $activeAlert) { alert in
            switch alert {
            case .remove(let name):
                return Alert(
                    title: Text(store.tf("phone.removeTitle", [name])),
                    primaryButton: .cancel(Text(store.t("common.cancel"))),
                    secondaryButton: .destructive(Text(store.t("common.remove"))) {
                        store.engine.removeComputer(id: computerId)
                    }
                )
            case .failed(let title, let message):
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

    private func content(_ snap: HomeSnapshot) -> some View {
        ScrollView {
            VStack(spacing: 0) {
                if snap.link != "connected", let text = snap.linkText {
                    LinkBannerView(text: text, needsPair: snap.needsPair) {
                        router.pushConnect(address: snap.repairAddress)
                    }
                } else if snap.oldHoot, let text = snap.oldHootText {
                    BannerView(text: text)
                }
                if !snap.needsYou.isEmpty {
                    GroupLabelView(text: store.t("sidebar.needsYou"))
                    ForEach(Array(snap.needsYou.enumerated()), id: \.offset) { _, row in
                        NeedsYouRowView(row: row) {
                            router.pushSession(computerId: computerId, sessionId: row.sessionId)
                        }
                    }
                }
                if !snap.needsYou.isEmpty {
                    GroupLabelView(text: store.t("sidebar.projects"))
                }
                ForEach(Array(snap.places.enumerated()), id: \.offset) { _, place in
                    PlaceRowView(place: place) {
                        openPlace(place)
                    }
                }
            }
            .padding(.top, 6)
            .padding(.bottom, 24)
        }
        .refreshable {
            store.engine.reconnect(computerId: computerId)
            store.engine.focused(computerId: computerId)
            try? await Task.sleep(nanoseconds: 600_000_000)
        }
    }

    private func openPlace(_ place: UiPlaceRow) {
        Task {
            let tap = await store.engine.openPlace(
                computerId: computerId,
                root: place.root,
                worktreePath: place.path
            )
            switch tap {
            case .session(let sessionId):
                router.pushSession(computerId: computerId, sessionId: sessionId)
            case .newSession(let root, let worktreePath):
                newSession = NewSessionRequest(
                    computerId: computerId,
                    root: root,
                    worktreePath: worktreePath,
                    fromTabs: false,
                    onStarted: nil,
                    onPresented: { sessionId in
                        router.pushSession(computerId: computerId, sessionId: sessionId)
                    }
                )
            case .failed(let message):
                activeAlert = .failed(store.t("sessions.couldNotOpen"), message)
            case .nothing:
                break
            }
        }
    }
}

private struct HomeTitleView: View {
    let store: HootStore
    let router: Router
    let name: String
    let onRemove: () -> Void
    @State private var showMenu = false

    var body: some View {
        Button {
            showMenu = true
        } label: {
            HStack(spacing: 4) {
                Text(name)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.foreground)
                    .lineLimit(1)
                IconView(name: "chevron-down", size: 14, color: Theme.muted)
            }
            .frame(maxWidth: 220)
        }
        .buttonStyle(.plain)
        .confirmationDialog("", isPresented: $showMenu, titleVisibility: .hidden) {
            let computers = store.app.computers
            let activeId = store.app.activeComputer?.id
            ForEach(computers, id: \.id) { computer in
                Button(computer.id == activeId ? "\(computer.name) ✓" : computer.name) {
                    store.engine.chooseComputer(id: computer.id)
                }
            }
            Button(store.t("computers.addComputerButton")) {
                router.pushConnect()
            }
            Button(store.tf("phone.removeMenu", [name]), role: .destructive) {
                onRemove()
            }
        }
    }
}

private struct BannerView: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 14))
            .foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .frame(height: 40)
            .background(Theme.accent)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .padding(.horizontal, 16)
            .padding(.top, 2)
            .padding(.bottom, 8)
    }
}

private struct LinkBannerView: View {
    let text: String
    let needsPair: Bool
    let onPair: () -> Void
    @Environment(HootStore.self) private var store

    var body: some View {
        HStack {
            Text(text)
                .font(.system(size: 14))
                .foregroundStyle(Theme.muted)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            if needsPair {
                Button(action: onPair) {
                    Text(store.t("computers.pair"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.foreground)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 40)
        .background(Theme.accent)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .padding(.bottom, 8)
    }
}

private struct GroupLabelView: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.top, 14)
            .padding(.bottom, 4)
    }
}

private struct NeedsYouRowView: View {
    let row: UiNeedsYouRow
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(alignment: .top, spacing: 10) {
                AgentIconView(toolId: row.toolId, size: 16)
                    .frame(width: 18, height: 20)
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.name)
                        .font(.system(size: 15))
                        .lineSpacing(3)
                        .foregroundStyle(Theme.foreground)
                        .lineLimit(1)
                    Text(row.whereText)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                StateLightView(state: row.state)
                    .frame(height: 20)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 9)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle(background: Theme.accent))
    }
}

private struct PlaceRowView: View {
    let place: UiPlaceRow
    let onTap: () -> Void
    @Environment(HootStore.self) private var store

    var body: some View {
        Button(action: onTap) {
            HStack(alignment: place.hasSessions ? .top : .center, spacing: 10) {
                if place.own {
                    IconView(name: "folder", size: 18, color: Theme.foreground)
                        .frame(width: 18, height: 20)
                }
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 6) {
                        Text(place.name)
                            .font(.system(size: 15))
                            .foregroundStyle(Theme.foreground)
                            .lineLimit(1)
                        if !place.branch.isEmpty {
                            HStack(spacing: 3) {
                                IconView(name: "git-branch", size: 12, color: Theme.muted)
                                Text(place.branch)
                                    .font(.system(size: 13))
                                    .foregroundStyle(Theme.muted)
                                    .lineLimit(1)
                            }
                        }
                        if place.missing {
                            Text(store.t("projects.missing"))
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(Theme.muted)
                                .padding(.horizontal, 5)
                                .frame(height: 18)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                                        .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                                )
                        }
                    }
                    .frame(height: 20)
                    if place.hasSessions {
                        secondLine
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let summary = place.summaryState {
                    StateLightView(state: summary)
                        .frame(height: 20)
                }
            }
            .padding(.leading, place.own ? 16 : 44)
            .padding(.trailing, 16)
            .padding(.vertical, place.hasSessions ? 9 : 0)
            .frame(minHeight: place.hasSessions ? nil : 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle(background: Theme.accent))
    }

    @ViewBuilder
    private var secondLine: some View {
        if !place.chips.isEmpty {
            HStack(spacing: 12) {
                ForEach(Array(place.chips.enumerated()), id: \.offset) { _, chip in
                    HStack(spacing: 2) {
                        AgentIconView(toolId: chip.toolId, size: 14)
                        StateLightView(state: chip.state)
                    }
                }
                if place.moreChips > 0 {
                    Text("+\(place.moreChips)")
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                }
            }
            .frame(height: 18)
            .padding(.top, 4)
        } else if let lead = place.lead {
            HStack(spacing: 6) {
                AgentIconView(toolId: lead.toolId, size: 14)
                Text(lead.name)
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.foreground)
                    .opacity(0.7)
                    .lineLimit(1)
            }
            .frame(height: 18)
            .padding(.top, 4)
        } else {
            EmptyView()
        }
    }
}

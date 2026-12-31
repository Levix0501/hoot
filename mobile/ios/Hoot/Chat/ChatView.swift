import SwiftUI

private struct BottomEdgeKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

private struct Centered<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
            .padding(.horizontal, 32)
    }
}

/// A session's native chat view: its conversation, its messages box, and where it shows it.
struct ChatView: View {
    let computerId: String
    let sessionId: String
    let ended: Bool
    @Environment(HootStore.self) private var store
    @State private var snapshot: ChatSnapshot?
    @State private var atBottom = true
    @State private var lastMeasure: (height: CGFloat, bottom: CGFloat)?
    @State private var slow = false
    @State private var waitsHeld = false

    private func refresh() {
        snapshot = store.engine.chatSnapshot(computerId: computerId, sessionId: sessionId)
    }

    private var stateKey: String {
        "\(snapshot?.tool == nil)|\(snapshot?.supported ?? false)|\(snapshot?.sessionExited ?? false)"
    }

    private var sendsCount: Int {
        guard let composer = snapshot?.composer else { return 0 }
        let waitingSends = composer.waiting.filter { !$0.canGo }.count
        return waitingSends
    }

    var body: some View {
        Group {
            if let snap = snapshot {
                content(snap)
            } else {
                Color.clear
            }
        }
        .task(id: sessionId) {
            refresh()
            store.engine.openChat(computerId: computerId, sessionId: sessionId)
        }
        .onDisappear {
            store.engine.closeChat(computerId: computerId, sessionId: sessionId)
        }
        .onChange(of: store.tick) { _, _ in
            refresh()
        }
        .task(id: stateKey) {
            slow = false
            if snapshot?.tool == nil, snapshot?.supported == true, snapshot?.sessionExited == false {
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                if !Task.isCancelled {
                    slow = true
                }
            }
        }
        .task(id: snapshot?.waitsElsewhere ?? false) {
            waitsHeld = false
            if snapshot?.waitsElsewhere == true {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                if !Task.isCancelled {
                    waitsHeld = true
                }
            }
        }
    }

    @ViewBuilder
    private func content(_ snap: ChatSnapshot) -> some View {
        if snap.chatSupported == false {
            Centered {
                Text(store.tf("phone.updateHootOn", [snap.computerName]))
                    .font(.system(size: 14))
                    .lineSpacing(6)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.muted)
            }
        } else if snap.tool == nil {
            if !snap.supported || snap.sessionExited || slow {
                Centered {
                    Text(store.tf("phone.chatUnavailable", [snap.computerName]))
                        .font(.system(size: 14))
                        .lineSpacing(6)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(Theme.muted)
                }
            } else {
                Centered {
                    SpinnerView(size: 18, color: Theme.muted)
                }
            }
        } else {
            conversation(snap)
        }
    }

    private func conversation(_ snap: ChatSnapshot) -> some View {
        VStack(spacing: 0) {
            ZStack(alignment: .bottom) {
                GeometryReader { outer in
                    ScrollViewReader { proxy in
                        ScrollView {
                            VStack(spacing: 0) {
                                if snap.hasEarlier {
                                    Button {
                                        atBottom = false
                                        store.engine.loadEarlier(computerId: computerId, sessionId: sessionId)
                                    } label: {
                                        Text(store.t("chatView.showEarlier"))
                                            .font(.system(size: 13, weight: .medium))
                                            .foregroundStyle(Theme.muted)
                                            .padding(.vertical, 8)
                                            .padding(.horizontal, 12)
                                    }
                                    .buttonStyle(.plain)
                                }
                                ConversationView(
                                    computerId: computerId,
                                    sessionId: sessionId,
                                    entries: snap.entries,
                                    began: snap.hasRows && !snap.earlier ? snap.began : []
                                )
                                Color.clear.frame(height: 1).id("bottom")
                            }
                            .padding(.horizontal, 12)
                            .padding(.top, 8)
                            .padding(.bottom, 16)
                            .background(
                                GeometryReader { geo in
                                    Color.clear.preference(
                                        key: BottomEdgeKey.self,
                                        value: geo.frame(in: .named("chatScroll")).maxY
                                    )
                                }
                            )
                        }
                        .coordinateSpace(name: "chatScroll")
                        .onPreferenceChange(BottomEdgeKey.self) { bottom in
                            let height = outer.size.height
                            if let last = lastMeasure,
                                abs(last.bottom - bottom) < 0.5,
                                abs(last.height - height) > 0.5
                            {
                                // The viewport changed size, as the keyboard opened: the user did not scroll.
                                lastMeasure = (height, bottom)
                                return
                            }
                            lastMeasure = (height, bottom)
                            let distance = height - bottom
                            let nowAtBottom = distance < 48
                            if nowAtBottom != atBottom {
                                atBottom = nowAtBottom
                            }
                        }
                        .onAppear {
                            DispatchQueue.main.async {
                                proxy.scrollTo("bottom", anchor: .bottom)
                            }
                        }
                        .onChange(of: snap) { _, _ in
                            guard atBottom else { return }
                            withAnimation(nil) {
                                proxy.scrollTo("bottom", anchor: .bottom)
                            }
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                                if atBottom {
                                    withAnimation(nil) {
                                        proxy.scrollTo("bottom", anchor: .bottom)
                                    }
                                }
                            }
                        }
                        .overlay(alignment: .bottom) {
                            if !atBottom && !ended {
                                Button {
                                    atBottom = true
                                    withAnimation(nil) {
                                        proxy.scrollTo("bottom", anchor: .bottom)
                                    }
                                } label: {
                                    HStack(spacing: 6) {
                                        if let awaits = snap.awaitsText {
                                            Text(awaits)
                                                .font(.system(size: 13, weight: .medium))
                                                .foregroundStyle(Theme.foreground)
                                        }
                                        IconView(name: "arrow-down", size: 15, color: Theme.foreground)
                                    }
                                    .padding(.horizontal, 12)
                                    .frame(height: 34)
                                    .background(Theme.card, in: Capsule())
                                    .overlay(
                                        Capsule().strokeBorder(
                                            Theme.border,
                                            lineWidth: 1 / UIScreen.main.scale
                                        )
                                    )
                                    .shadow(color: Color.black.opacity(0.12), radius: 6, x: 0, y: 2)
                                }
                                .buttonStyle(.plain)
                                .padding(.bottom, 12)
                            }
                        }
                    }
                }
            }

            if !ended {
                if waitsHeld {
                    HStack(spacing: 8) {
                        AgentIconView(toolId: snap.tool ?? "", size: 16)
                        Text(snap.waitsText ?? "")
                            .font(.system(size: 14))
                            .foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .overlay(alignment: .top) {
                        Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                    }
                } else if let composer = snap.composer, let tool = snap.tool {
                    ComposerView(
                        computerId: computerId,
                        sessionId: sessionId,
                        composer: composer
                    )
                    .padding(.horizontal, 12)
                    .padding(.top, 6)
                    .padding(.bottom, 8)
                    .id("\(sessionId)|\(tool)")
                }
            }
        }
    }
}

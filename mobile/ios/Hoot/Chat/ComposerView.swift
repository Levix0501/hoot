import SwiftUI

/// The composer dock: notices, queued messages, slash commands, the input, and its controls.
struct ComposerView: View {
    let computerId: String
    let sessionId: String
    let composer: UiComposer
    @Environment(HootStore.self) private var store
    @State private var draft = ""
    @State private var lastEdited: String?
    @State private var expandedWaiting = false
    @FocusState private var focused: Bool

    private var empty: Bool {
        draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var stops: Bool {
        composer.canStop && empty
    }

    private func editDraft(_ text: String) {
        draft = text
        lastEdited = text
        store.engine.setDraft(computerId: computerId, key: sessionId, text: text)
    }

    private func send() {
        guard !empty, composer.connected else { return }
        let text = draft
        draft = ""
        store.engine.setDraft(computerId: computerId, key: sessionId, text: "")
        Task {
            _ = await store.engine.sendMessage(computerId: computerId, sessionId: sessionId, text: text)
        }
    }

    private func stop() {
        Task {
            await store.engine.stopTurn(computerId: computerId, sessionId: sessionId)
        }
    }

    private func pickMode() {
        guard let mode = composer.mode, !composer.modes.isEmpty else { return }
        let options = composer.modes.map { each in
            each.id == mode.id ? "\(each.name) ✓" : each.name
        }
        store.presentChoices(options) { index in
            guard composer.modes.indices.contains(index) else { return }
            let picked = composer.modes[index].id
            Task {
                _ = await store.engine.changeMode(
                    computerId: computerId,
                    sessionId: sessionId,
                    mode: picked
                )
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !composer.notices.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(composer.notices.enumerated()), id: \.offset) { _, notice in
                        HStack(alignment: .top, spacing: 6) {
                            IconView(
                                name: "alert-circle",
                                size: 14,
                                color: notice.level == "error" ? Theme.destructive : Theme.amber
                            )
                            Text(notice.text + notice.detail)
                                .font(.system(size: 12.5))
                                .lineSpacing(3)
                                .foregroundStyle(notice.level == "error" ? Theme.destructive : Theme.amber)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
                .padding(.horizontal, 2)
                .padding(.bottom, 6)
            }
            if !composer.waiting.isEmpty {
                waitingBox
                    .padding(.bottom, 6)
            }
            if !composer.commands.isEmpty {
                commandMenu
                    .padding(.bottom, 6)
            }
            inputBox
        }
        .onAppear {
            draft = composer.draft
        }
        .onChange(of: composer.draft) { _, next in
            if lastEdited == next {
                lastEdited = nil
            } else if next != draft {
                draft = next
            }
        }
        .task(id: composer.commandPrefix) {
            if composer.commandPrefix != nil {
                _ = await store.engine.listCommands(computerId: computerId, sessionId: sessionId)
            }
        }
    }

    private var waitingBox: some View {
        let first = composer.waiting[0]
        let more = composer.waiting.count - 1
        let waiting = composer.waiting
        return VStack(alignment: .leading, spacing: 0) {
            Button {
                expandedWaiting.toggle()
            } label: {
                HStack(spacing: 8) {
                    Text(first.shownText)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.foreground)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if more > 0 {
                        Text("+\(more)")
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                    }
                    IconView(name: expandedWaiting ? "chevron-down" : "chevron-up", size: 14, color: Theme.muted)
                }
                .padding(.horizontal, 12)
                .frame(height: 36)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if expandedWaiting {
                ScrollView(.vertical, showsIndicators: false) {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(waiting.enumerated()), id: \.offset) { index, message in
                            HStack(spacing: 8) {
                                Text("\(index + 1)")
                                    .font(.system(size: 12))
                                    .foregroundStyle(Theme.muted)
                                    .frame(width: 14, alignment: .center)
                                Text(message.shownText.isEmpty ? message.text : message.shownText)
                                    .font(.system(size: 13))
                                    .lineSpacing(4)
                                    .foregroundStyle(Theme.foreground)
                                    .lineLimit(2)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                if message.canGo {
                                    HStack(spacing: 2) {
                                        Button {
                                            Task {
                                                await store.engine.retractMessage(
                                                    computerId: computerId,
                                                    sessionId: sessionId,
                                                    text: message.text,
                                                    toDraft: true
                                                )
                                            }
                                        } label: {
                                            IconView(name: "pencil", size: 14, color: Theme.muted)
                                                .padding(4)
                                        }
                                        .buttonStyle(.plain)
                                        Button {
                                            Task {
                                                await store.engine.retractMessage(
                                                    computerId: computerId,
                                                    sessionId: sessionId,
                                                    text: message.text,
                                                    toDraft: false
                                                )
                                            }
                                        } label: {
                                            IconView(name: "x", size: 14, color: Theme.muted)
                                                .padding(4)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .overlay(alignment: .top) {
                                Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                            }
                        }
                    }
                }
                .frame(maxHeight: 200)
            }
        }
        .background(Theme.field)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }

    private var commandMenu: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(composer.commands.enumerated()), id: \.offset) { _, command in
                    Button {
                        let text = "/\(command.name) "
                        draft = text
                        store.engine.setDraft(computerId: computerId, key: sessionId, text: text)
                    } label: {
                        HStack(spacing: 10) {
                            Text("/\(command.name)")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(Theme.foreground)
                            Text(command.description)
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(.horizontal, 10)
                        .frame(height: 36)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent))
                }
            }
        }
        .frame(maxHeight: 180)
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }

    private var inputBox: some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(
                "",
                text: Binding(
                    get: { draft },
                    set: { editDraft($0) }
                ),
                prompt: Text(store.t("chatView.message")).foregroundStyle(Theme.muted),
                axis: .vertical
            )
            .font(.system(size: 15))
            .lineSpacing(7)
            .foregroundStyle(Theme.foreground)
            .lineLimit(1...5)
            .focused($focused)
            .accessibilityLabel(store.t("chatView.message"))
            .padding(.top, 8)

            HStack(spacing: 6) {
                if let mode = composer.mode, !composer.modes.isEmpty {
                    Button {
                        pickMode()
                    } label: {
                        HStack(spacing: 4) {
                            IconView(name: mode.icon, size: 14, color: Theme.muted)
                            Text(mode.name)
                                .font(.system(size: 12.5, weight: .medium))
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                            IconView(name: "chevron-down", size: 12, color: Theme.muted)
                        }
                        .padding(.horizontal, 8)
                        .frame(height: 30)
                        .frame(maxWidth: 230, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent, radius: 15))
                }
                Spacer(minLength: 0)
                Button {
                    if stops {
                        stop()
                    } else {
                        send()
                    }
                } label: {
                    Group {
                        if stops {
                            IconView(name: "square", size: 12, color: Theme.primaryForeground, fill: true)
                        } else {
                            IconView(name: "arrow-up", size: 17, color: Theme.primaryForeground)
                        }
                    }
                    .frame(width: 32, height: 32)
                    .background(Theme.primary, in: Circle())
                }
                .buttonStyle(PressableStyle(opacity: 0.85))
                .accessibilityLabel(store.t(stops ? "chatView.stop" : "chatView.send"))
                .disabled(!stops && (empty || !composer.connected))
                .opacity(!stops && (empty || !composer.connected) ? 0.35 : 1)
            }
            .frame(minHeight: 34)
            .padding(.top, 4)
        }
        .padding(.horizontal, 14)
        .padding(.top, 0)
        .padding(.bottom, 6)
        .background(Theme.field)
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

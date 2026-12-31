import SwiftUI

/// The plan the agent asks about, and the ways to answer it.
struct PlanCard: View {
    let card: UiPlanCard
    let computerId: String
    let sessionId: String
    @Environment(HootStore.self) private var store
    @State private var opened = false
    @State private var answer: PlanAnswer?
    @State private var pickedMode: String?
    @State private var draft: String = ""
    @State private var lastEdited: String?
    @FocusState private var draftFocused: Bool

    private struct PlanAnswer {
        let allow: Bool
        let mode: String?
    }

    private var isApproved: Bool {
        card.approved || answer?.allow == true
    }

    private var selectedMode: UiMode? {
        guard let ask = card.ask else { return nil }
        return ask.modes.first(where: { $0.id == pickedMode }) ?? ask.modes.first
    }

    private var folds: Bool {
        isApproved || card.over
    }

    private var isAsked: Bool {
        card.ask != nil && !card.over && answer == nil
    }

    private var isOpen: Bool {
        !folds || opened
    }

    private var writes: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func approve(_ mode: String?) {
        guard answer == nil else { return }
        answer = PlanAnswer(allow: true, mode: mode)
        store.engine.answerAsk(
            computerId: computerId,
            sessionId: sessionId,
            askId: card.ask?.askId ?? 0,
            answer: UiAnswer(allow: true, always: nil, answers: [:], mode: mode)
        )
    }

    private func deny() {
        guard answer == nil else { return }
        answer = PlanAnswer(allow: false, mode: nil)
        store.engine.answerAsk(
            computerId: computerId,
            sessionId: sessionId,
            askId: card.ask?.askId ?? 0,
            answer: UiAnswer(allow: false, always: nil, answers: [:], mode: nil)
        )
    }

    private func send() {
        guard writes else { return }
        Task {
            _ = await store.engine.sendPlanMessage(computerId: computerId, sessionId: sessionId)
        }
    }

    private func editDraft(_ text: String) {
        draft = text
        lastEdited = text
        if let ask = card.ask {
            store.engine.setDraft(computerId: computerId, key: ask.draftKey, text: text)
        }
    }

    private func modeBadgeText() -> String? {
        if isApproved {
            if let answer, answer.allow, let mode = answer.mode {
                return card.ask?.modes.first(where: { $0.id == mode })?.name ?? store.engine.modeName(mode: mode)
            }
            return card.modeLabel
        }
        if let version = card.version {
            return store.tf("chatView.planVersion", ["\(version)"])
        }
        return nil
    }

    private func pickMode() {
        guard let ask = card.ask, !ask.modes.isEmpty else { return }
        let options = ask.modes.map { mode in
            mode.id == selectedMode?.id ? "\(mode.name) ✓" : mode.name
        }
        store.presentChoices(options) { index in
            if ask.modes.indices.contains(index) {
                pickedMode = ask.modes[index].id
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            if isOpen {
                ScrollView(.vertical, showsIndicators: false) {
                    MarkdownView(blocks: card.blocks)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                }
                .frame(maxHeight: 320, alignment: .top)
                .overlay(alignment: .top) {
                    Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                }
            }
            if isAsked, let ask = card.ask {
                reply(ask)
                    .overlay(alignment: .top) {
                        Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                    }
            }
        }
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
        .onAppear {
            if draft.isEmpty, let current = card.ask?.draft {
                draft = current
            }
        }
        .onChange(of: card.ask?.draft) { _, next in
            guard let next else { return }
            if lastEdited == next {
                lastEdited = nil
            } else if next != draft {
                draft = next
            }
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            if isAsked {
                WaitingDot(color: Theme.amber)
            } else {
                IconView(
                    name: isApproved ? "circle-check" : "list-todo",
                    size: 15,
                    color: isApproved ? Theme.emerald : Theme.muted
                )
            }
            Text(store.t(isApproved ? "chatView.planApproved" : "chatView.plan"))
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.foreground)
            if let badge = modeBadgeText() {
                Text(badge)
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
            }
            Spacer(minLength: 0)
            if folds {
                Button {
                    opened.toggle()
                } label: {
                    HStack(spacing: 3) {
                        Text(store.t(opened ? "chatView.hidePlan" : "chatView.showPlan"))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Theme.muted)
                        IconView(name: opened ? "chevron-up" : "chevron-down", size: 13, color: Theme.muted)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
    }

    private func reply(_ ask: UiPlanAsk) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(
                "",
                text: Binding(
                    get: { draft },
                    set: { editDraft($0) }
                ),
                prompt: Text(store.t("chatView.changePlan")).foregroundStyle(Theme.muted),
                axis: .vertical
            )
            .font(.system(size: 14))
            .lineSpacing(4)
            .foregroundStyle(Theme.foreground)
            .lineLimit(1...4)
            .focused($draftFocused)
            .padding(.horizontal, 14)
            .padding(.top, 10)
            .padding(.bottom, 4)
            .frame(minHeight: 42)

            HStack(spacing: 8) {
                if !writes {
                    Button {
                        deny()
                    } label: {
                        Text(store.t(ask.stops ? "common.cancel" : "chatView.keepPlanning"))
                            .font(.system(size: 14))
                            .foregroundStyle(Theme.foreground)
                            .frame(height: 34)
                            .padding(.horizontal, 10)
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent))
                }
                Spacer(minLength: 0)
                if let mode = selectedMode {
                    Button {
                        pickMode()
                    } label: {
                        HStack(spacing: 4) {
                            IconView(name: mode.icon, size: 13, color: Theme.muted)
                            Text(mode.name)
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(Theme.muted)
                            IconView(name: "chevron-down", size: 12, color: Theme.muted)
                        }
                        .padding(.horizontal, 8)
                        .frame(height: 30)
                        .overlay(
                            Capsule().strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                        )
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent))
                }
                if writes && ask.takesWords {
                    Button {
                        let mode = selectedMode?.id
                        approve(mode)
                        send()
                    } label: {
                        Text(store.t("chatView.approveAndSend"))
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.foreground)
                            .frame(height: 34)
                            .padding(.horizontal, 12)
                            .overlay(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                            )
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent))
                }
                Button {
                    if writes {
                        send()
                    } else {
                        approve(selectedMode?.id)
                    }
                } label: {
                    Text(store.t(writes ? "chatView.send" : "chatView.approvePlan"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.primaryForeground)
                        .frame(height: 34)
                        .padding(.horizontal, 16)
                        .background(Theme.primary, in: Capsule())
                }
                .buttonStyle(PressableStyle(opacity: 0.85))
            }
            .padding(.horizontal, 10)
            .padding(.top, 4)
            .padding(.bottom, 10)
        }
    }
}

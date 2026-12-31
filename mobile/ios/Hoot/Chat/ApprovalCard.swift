import SwiftUI

/// What the agent asks to be allowed: all of what it is to do, and under that the ways to answer.
struct ApprovalCard: View {
    let card: UiApprovalCard
    let computerId: String
    let sessionId: String
    @Environment(HootStore.self) private var store
    @Environment(\.colorScheme) private var scheme
    @State private var sent = false

    private func give(allow: Bool, always: Bool? = nil) {
        guard !sent else { return }
        sent = true
        store.engine.answerAsk(
            computerId: computerId,
            sessionId: sessionId,
            askId: card.askId,
            answer: UiAnswer(allow: allow, always: always, answers: [:], mode: nil)
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(card.calls.enumerated()), id: \.offset) { index, entry in
                        VStack(alignment: .leading, spacing: 0) {
                            if index > 0 {
                                Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                            }
                            HStack(alignment: .top, spacing: 8) {
                                WaitingDot(color: Theme.amber).padding(.top, 5)
                                Text(entry.call.name)
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(Theme.foreground)
                                Text(entry.subject)
                                    .font(.system(size: 13))
                                    .lineSpacing(4)
                                    .foregroundStyle(Theme.muted)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                if let agent = entry.agent {
                                    Text(agent)
                                        .font(.system(size: 11))
                                        .foregroundStyle(Theme.muted)
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)

                            if !entry.call.parts.isEmpty {
                                WholePartsView(call: entry.call)
                                    .overlay(alignment: .top) {
                                        Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                                    }
                            }
                        }
                    }
                }
            }
            .frame(maxHeight: 260, alignment: .top)

            footer
                .overlay(alignment: .top) {
                    Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                }
        }
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
        .opacity(sent ? 0.5 : 1)
        .disabled(sent)
    }

    private var footer: some View {
        HStack(alignment: .bottom, spacing: 8) {
            Button {
                give(allow: false)
            } label: {
                Text(store.t("chatView.deny"))
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.foreground)
                    .frame(height: 34)
                    .padding(.horizontal, 10)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Spacer(minLength: 0)

            HStack(spacing: 8) {
                if let label = card.alwaysLabel {
                    Button {
                        give(allow: true, always: true)
                    } label: {
                        Text(label)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.foreground)
                            .lineLimit(3)
                            .multilineTextAlignment(.leading)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .frame(minHeight: 34)
                            .overlay(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                            )
                    }
                    .buttonStyle(PressableStyle(background: Theme.accent))
                }
                Button {
                    give(allow: true)
                } label: {
                    Text(store.t("chatView.allow"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.primaryForeground)
                        .frame(height: 34)
                        .padding(.horizontal, 16)
                        .background(Theme.primary, in: Capsule())
                }
                .buttonStyle(PressableStyle(opacity: 0.85))
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 10)
    }
}

/// A button that accents its background or dims while pressed, as plain buttons on iOS do not.
struct PressableStyle: ButtonStyle {
    var background: Color? = nil
    var opacity: Double = 1
    var radius: CGFloat = 0

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(
                configuration.isPressed ? (background ?? Color.clear) : Color.clear,
                in: RoundedRectangle(cornerRadius: radius, style: .continuous)
            )
            .opacity(configuration.isPressed ? opacity : 1)
    }
}

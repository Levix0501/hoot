import SwiftUI

struct NoticeRowView: View {
    let level: String
    let text: String
    let detail: String

    var body: some View {
        let color = level == "error" ? Theme.destructive : Theme.amber
        HStack(alignment: .top, spacing: 6) {
            IconView(name: "alert-circle", size: 14, color: color)
            Text(text + detail)
                .font(.system(size: 13))
                .lineSpacing(6)
                .foregroundStyle(color)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct OutputRow: View {
    let text: String

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            ScrollView(.vertical, showsIndicators: false) {
                Text(text)
                    .font(Theme.mono(12.5))
                    .lineSpacing(5)
                    .foregroundStyle(Theme.muted)
                    .textSelection(.enabled)
            }
            .frame(maxHeight: 220, alignment: .top)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

/// A session's conversation: what was said and done so far, and what its agent writes now.
struct ConversationView: View {
    let computerId: String
    let sessionId: String
    let entries: [UiEntry]
    let began: [UiNotice]
    @Environment(HootStore.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !began.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(began.enumerated()), id: \.offset) { _, notice in
                        NoticeRowView(level: notice.level, text: notice.text, detail: notice.detail)
                    }
                }
            }
            ForEach(Array(entries.enumerated()), id: \.offset) { index, entry in
                entryView(entry)
                    .id(index)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func backgroundLine(
        stateLabel: String,
        text: String,
        isAgent: Bool,
        mono: Bool,
        failed: Bool
    ) -> Text {
        let color = failed ? Theme.destructive : Theme.muted
        let prefix = isAgent ? store.t("chatView.subagent") + " " : ""
        var line = Text(stateLabel).foregroundStyle(color)
        line = line + Text(" · ").foregroundStyle(color)
        line = line + Text(prefix).foregroundStyle(color)
        if mono {
            line = line + Text(text).font(Theme.mono(13)).foregroundStyle(color)
        } else {
            line = line + Text(text).foregroundStyle(color)
        }
        return line.font(.system(size: 13))
    }

    @ViewBuilder
    private func entryView(_ entry: UiEntry) -> some View {
        switch entry {
        case .message(let id, let text, let pictures, let sending):
            MessageBubble(text: text, pictures: pictures, isSending: sending).id(id)
        case .prose(_, let blocks):
            MarkdownView(blocks: blocks)
        case .steps(let steps, let status):
            StepsView(steps: steps, status: status)
        case .plan(let card):
            PlanCard(card: card, computerId: computerId, sessionId: sessionId).id(card.id)
        case .questions(let card):
            QuestionsCard(card: card, computerId: computerId, sessionId: sessionId)
                .id("q:\(card.id):\(card.itemId)")
        case .approval(let card):
            ApprovalCard(card: card, computerId: computerId, sessionId: sessionId).id(card.askId)
        case .output(_, let text):
            OutputRow(text: text)
        case .note(_, let text):
            Text(text)
                .font(.system(size: 13))
                .lineSpacing(6)
                .foregroundStyle(Theme.muted)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        case .background(_, _, let stateLabel, let text, let isAgent, let mono, let failed):
            if !text.isEmpty {
                backgroundLine(
                    stateLabel: stateLabel,
                    text: text,
                    isAgent: isAgent,
                    mono: mono,
                    failed: failed
                )
                .lineSpacing(6)
                .lineLimit(1)
            }
        case .notice(_, let level, let text, let detail):
            NoticeRowView(level: level, text: text, detail: detail)
        case .ended(_, let text), .stopped(_, let text):
            HStack {
                Text(text)
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
            }
            .padding(.vertical, 4)
            .frame(minHeight: 24)
            .frame(maxWidth: .infinity, alignment: .leading)
        case .compacted(_, let blocks):
            CompactedRowView(blocks: blocks)
        case .markdown(_, let blocks):
            MarkdownView(blocks: blocks)
        }
    }
}

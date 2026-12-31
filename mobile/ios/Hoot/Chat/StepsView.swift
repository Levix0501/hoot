import SwiftUI

private let between: String = " · "

/// What there is to see of a step once it is opened.
struct StepPartsView: View {
    let detail: UiStepDetail

    var body: some View {
        Group {
            switch detail {
            case .thought(let blocks, _):
                ThoughtText(blocks: blocks)
            case .call(let call):
                ToolPartsView(call: call)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

/// A step on a line of its own in the expanded run of steps.
private struct StepRowView: View {
    let row: UiStepRow
    let worksSince: Double?
    @Environment(HootStore.self) private var store
    @State private var open = false
    @State private var elapsed = LiveElapsed()

    private var runs: Bool {
        row.status == "running" && worksSince != nil
    }

    private var goesOn: Bool {
        row.status == "running"
    }

    private func elapsedNow() -> Double {
        guard row.timeSince != nil else { return row.timeMs }
        return elapsed.elapsed(base: row.timeMs, since: row.timeSince)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                if row.hasMore { open.toggle() }
            } label: {
                HStack(spacing: 6) {
                    ZStack {
                        if runs {
                            SpinnerView(size: 13, color: Theme.muted)
                        } else {
                            IconView(name: row.icon, size: 14, color: Theme.muted)
                        }
                    }
                    .frame(width: 18)

                    Text(row.text)
                        .font(.system(size: 13))
                        .lineSpacing(4)
                        .foregroundStyle(Theme.foreground)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    if let lines = row.lines, lines.added + lines.removed > 0 {
                        InlineChanges(lines: lines)
                    }

                    if let failed = row.failedLabel {
                        Text(failed)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Theme.destructive)
                    } else {
                        let value = elapsedNow()
                        if value >= (goesOn ? 100 : 1) {
                            Text(store.engine.stepTimeText(ms: value, goesOn: goesOn))
                                .font(.system(size: 12))
                                .foregroundStyle(Theme.muted)
                        }
                    }

                    if row.hasMore {
                        IconView(name: open ? "chevron-up" : "chevron-down", size: 13, color: Theme.muted)
                    }
                }
                .padding(.vertical, 5)
                .padding(.trailing, 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!row.hasMore)

            if open {
                StepPartsView(detail: row.detail)
                    .padding(.bottom, 8)
            }
        }
        .task(id: "\(row.status)|\(row.timeSince ?? -1)") {
            if row.timeSince != nil {
                elapsed.start(since: row.timeSince, every: 0.1)
            } else {
                elapsed.stop()
            }
        }
        .onDisappear { elapsed.stop() }
    }
}

private struct InlineChanges: View {
    let lines: UiLineCount

    var body: some View {
        HStack(spacing: 0) {
            if lines.added > 0 {
                Text("+\(lines.added)")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.emerald)
            }
            if lines.added > 0 && lines.removed > 0 {
                Text(" ")
            }
            if lines.removed > 0 {
                Text("-\(lines.removed)")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.destructive)
            }
        }
    }
}

/// The steps an agent took one after the other, on one line that opens them.
struct StepsView: View {
    let steps: UiSteps
    let status: String
    @Environment(HootStore.self) private var store
    @State private var open = false
    @State private var elapsed = LiveElapsed()

    private var summary: UiStepsSummary {
        steps.summary
    }

    private var goesOn: Bool {
        status != "idle"
    }

    private var worksSince: Double? {
        status == "busy" ? (summary.timeSince ?? 0) : nil
    }

    private var opens: Bool {
        if let only = steps.only {
            return only.hasMore
        }
        return true
    }

    private func elapsedNow() -> Double {
        guard summary.timeSince != nil else { return summary.timeMs }
        return elapsed.elapsed(base: summary.timeMs, since: summary.timeSince)
    }

    private func summaryText(_ timeText: String) -> Text {
        var line = Text("")
        if let purpose = summary.purposePrefix {
            line = line + Text(purpose).foregroundStyle(Theme.muted) + Text(between).foregroundStyle(Theme.muted)
        }
        if let text = summary.summary {
            line = line + Text(text).foregroundStyle(Theme.foreground)
        } else {
            for (index, deed) in summary.deeds.enumerated() {
                if index > 0 {
                    line = line + Text(between).foregroundStyle(Theme.foreground)
                }
                line = line + Text(deed.text).foregroundStyle(Theme.foreground)
                if deed.added > 0 {
                    line = line + Text(" +\(deed.added)").foregroundStyle(Theme.emerald)
                }
                if deed.removed > 0 {
                    line = line + Text(" -\(deed.removed)").foregroundStyle(Theme.destructive)
                }
            }
        }
        if let lines = summary.onlyLines {
            if lines.added > 0 {
                line = line + Text(" +\(lines.added)").foregroundStyle(Theme.emerald)
            }
            if lines.removed > 0 {
                line = line + Text(" -\(lines.removed)").foregroundStyle(Theme.destructive)
            }
        }
        if let done = summary.labelDone {
            line = line + Text(between).foregroundStyle(Theme.muted) + Text(done).foregroundStyle(Theme.muted)
        }
        if let failures = summary.labelFailures {
            line = line + Text(between).foregroundStyle(Theme.destructive)
                + Text(failures).foregroundStyle(Theme.destructive)
        }
        if (summary.only || summary.failedCount == 0) && !timeText.isEmpty {
            line = line + Text(between).foregroundStyle(Theme.muted) + Text(timeText).foregroundStyle(Theme.muted)
        }
        return line
    }

    var body: some View {
        let value = elapsedNow()
        let timeText = value >= (goesOn ? 100 : 1) ? store.engine.stepTimeText(ms: value, goesOn: goesOn) : ""
        VStack(alignment: .leading, spacing: 0) {
            Button {
                if opens { open.toggle() }
            } label: {
                HStack(alignment: .top, spacing: 6) {
                    IconView(name: "chevron-right", size: 15, color: Theme.muted)
                        .rotationEffect(.degrees(open ? 90 : 0))
                    HStack(spacing: 4) {
                        ForEach(Array(summary.icons.enumerated()), id: \.offset) { _, icon in
                            IconView(name: icon, size: 14, color: Theme.muted)
                        }
                    }
                    .padding(.top, 2)

                    summaryText(timeText)
                        .font(.system(size: 13, weight: .medium))
                        .lineSpacing(4)
                        .multilineTextAlignment(.leading)
                        .lineLimit(open && summary.only ? nil : 2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, 5)
                .padding(.leading, 2)
                .padding(.trailing, 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!opens)

            if open {
                VStack(alignment: .leading, spacing: 6) {
                    if let only = steps.only {
                        StepPartsView(detail: only.detail)
                    } else {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(steps.rows.enumerated()), id: \.offset) { _, row in
                                StepRowView(row: row, worksSince: worksSince)
                            }
                        }
                        .padding(.leading, 8)
                        .overlay(alignment: .leading) {
                            Rectangle().fill(Theme.border).frame(width: 1)
                        }
                        .padding(.leading, 5)

                        if steps.showCollapse {
                            Button {
                                open = false
                            } label: {
                                HStack(spacing: 6) {
                                    IconView(name: "chevron-up", size: 14, color: Theme.muted)
                                    Text(store.t("chatView.collapse"))
                                        .font(.system(size: 12, weight: .medium))
                                        .foregroundStyle(Theme.muted)
                                }
                                .padding(.vertical, 6)
                                .padding(.leading, 2)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(.leading, 8)
                .padding(.trailing, 2)
                .padding(.bottom, 4)
            }
        }
        .task(id: "\(status)|\(summary.goesOn)|\(summary.timeSince ?? -1)") {
            if summary.timeSince != nil {
                elapsed.start(since: summary.timeSince, every: 0.1)
            } else {
                elapsed.stop()
            }
        }
        .onDisappear { elapsed.stop() }
    }
}

/// The row that says a conversation was compacted; taps show its summary where there is one.
struct CompactedRowView: View {
    let blocks: [MdBlock]?
    @Environment(HootStore.self) private var store
    @State private var open = false

    private var divider: some View {
        HStack(spacing: 10) {
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
            Text(store.t("chatView.compacted"))
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted)
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
        }
        .padding(.vertical, 6)
    }

    var body: some View {
        if let blocks {
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    open.toggle()
                } label: {
                    divider
                }
                .buttonStyle(.plain)
                if open {
                    ScrollView(.vertical, showsIndicators: false) {
                        MarkdownView(blocks: blocks)
                    }
                    .frame(maxHeight: 260, alignment: .top)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                    )
                }
            }
        } else {
            divider
        }
    }
}

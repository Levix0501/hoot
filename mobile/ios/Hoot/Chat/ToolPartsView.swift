import SwiftUI

private let maxDetailHeight: CGFloat = 280

/// A bordered monospace block that scrolls both ways, capped in height.
struct CodeCard<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            ScrollView(.vertical, showsIndicators: false) {
                content()
            }
            .frame(maxHeight: maxDetailHeight, alignment: .top)
        }
        .padding(8)
        .background(Theme.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

private struct Nothing: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 12))
            .foregroundStyle(Theme.muted)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
    }
}

private struct ExitBadge: View {
    let code: Int64
    @Environment(HootStore.self) private var store
    var body: some View {
        Text(store.tf("chatView.card.exitCode", ["\(code)"]))
            .font(.system(size: 11, weight: .medium))
            .foregroundStyle(Theme.destructive)
    }
}

private struct FileName: View {
    let path: String
    let color: Color
    var body: some View {
        Text(path)
            .font(Theme.mono(12.5, weight: .medium))
            .foregroundStyle(color)
            .lineLimit(1)
    }
}

private struct Section<Content: View>: View {
    @ViewBuilder var content: () -> Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            content()
        }
        .padding(.vertical, 8)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private func openAddress(_ address: String) {
    guard let url = URL(string: address), let scheme = url.scheme?.lowercased(),
        scheme == "http" || scheme == "https"
    else { return }
    UIApplication.shared.open(url)
}

/// One part of what a tool was given or gave, as the chat view shows it.
struct PartView: View {
    let part: UiPart
    let call: UiCall
    let index: Int
    @Environment(HootStore.self) private var store

    var body: some View {
        switch part {
        case .command(let purpose, let text):
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    if let purpose, !purpose.isEmpty {
                        Text(purpose).font(.system(size: 12)).foregroundStyle(Theme.muted)
                    }
                    ScrollView(.horizontal, showsIndicators: false) {
                        (Text("$ ").foregroundStyle(Theme.muted) + Text(text).foregroundStyle(Theme.foreground))
                            .font(Theme.mono(12.5))
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.codeBg)
            }
        case .code(let name, let tone, let text):
            Section {
                FileName(path: name, color: toneColor(tone))
                CodeCard {
                    Text(text)
                        .font(Theme.mono(12.5))
                        .foregroundStyle(Theme.foreground)
                        .textSelection(.enabled)
                }
            }
        case .edit(let name, let before, let after):
            Section {
                FileName(path: name, color: Theme.muted)
                CodeCard {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(before.enumerated()), id: \.offset) { _, line in
                            Text("- \(line)")
                                .font(Theme.mono(12.5))
                                .foregroundStyle(Theme.foreground)
                                .padding(.horizontal, 2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Theme.diffRemovedBg)
                        }
                        ForEach(Array(after.enumerated()), id: \.offset) { _, line in
                            Text("+ \(line)")
                                .font(Theme.mono(12.5))
                                .foregroundStyle(Theme.foreground)
                                .padding(.horizontal, 2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Theme.diffAddedBg)
                        }
                    }
                }
            }
        case .patch(let name, let lines):
            Section {
                if let name { FileName(path: name, color: Theme.muted) }
                CodeCard {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                            Text(line.text)
                                .font(Theme.mono(12.5))
                                .foregroundStyle(line.kind == .hunk ? Theme.muted : Theme.foreground)
                                .padding(.horizontal, 2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(patchBackground(line.kind))
                        }
                    }
                }
            }
        case .input(let entries):
            Section {
                Text(store.t("chatView.card.given"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.muted)
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(entries.enumerated()), id: \.offset) { _, entry in
                        HStack(alignment: .top, spacing: 10) {
                            Text(entry.key)
                                .font(Theme.mono(12))
                                .foregroundStyle(Theme.muted)
                                .frame(width: 90, alignment: .leading)
                            Text(entry.value)
                                .font(Theme.mono(12.5))
                                .foregroundStyle(Theme.foreground)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
        case .output(let label, let view):
            Section {
                if let label {
                    Text(label)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.muted)
                }
                outputView(view)
            }
        case .prose(let label, let dim, let blocks):
            Section {
                if let label {
                    Text(label)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.muted)
                }
                MarkdownView(blocks: blocks)
                    .opacity(dim ? 0.85 : 1)
            }
        case .todos(let items):
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(items.enumerated()), id: \.offset) { _, todo in
                        HStack(alignment: .top, spacing: 8) {
                            ZStack {
                                switch todo.status {
                                case "done":
                                    IconView(name: "circle-check", size: 14, color: Theme.emerald)
                                case "now":
                                    SpinnerView(size: 13, color: Theme.amber)
                                default:
                                    Circle()
                                        .strokeBorder(
                                            todo.status == "dropped" ? Theme.faint : Theme.muted,
                                            lineWidth: 1.5
                                        )
                                        .frame(width: 12, height: 12)
                                }
                            }
                            .frame(width: 16, height: 20)
                            Text(todo.text)
                                .font(.system(size: 14))
                                .lineSpacing(4)
                                .foregroundStyle(todo.status == "dropped" ? Theme.muted : Theme.foreground)
                                .strikethrough(todo.status == "dropped")
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
        case .pages(let pages):
            Section {
                if pages.isEmpty {
                    Nothing(text: store.t("chatView.card.noResults"))
                } else {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(pages.enumerated()), id: \.offset) { _, page in
                            Button {
                                openAddress(page.address)
                            } label: {
                                VStack(alignment: .leading, spacing: 0) {
                                    (Text(page.title + "  ").foregroundStyle(Theme.foreground).font(.system(size: 14, weight: .medium))
                                        + Text(page.host).foregroundStyle(Theme.calloutNote).font(.system(size: 12)))
                                    if !page.excerpt.isEmpty {
                                        Text(page.excerpt)
                                            .font(.system(size: 12))
                                            .lineSpacing(3)
                                            .foregroundStyle(Theme.muted)
                                            .lineLimit(2)
                                            .padding(.top, 2)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.vertical, 2)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func outputView(_ view: UiOutputView) -> some View {
        switch view {
        case .numbered(let lines):
            CodeCard {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        HStack(alignment: .top, spacing: 8) {
                            Text(line.number)
                                .font(Theme.mono(12))
                                .foregroundStyle(Theme.faint)
                                .frame(minWidth: 28, alignment: .trailing)
                            Text(line.text)
                                .font(Theme.mono(12.5))
                                .foregroundStyle(Theme.foreground)
                                .textSelection(.enabled)
                        }
                    }
                }
            }
        case .markdown(let blocks):
            MarkdownView(blocks: blocks)
        case .text(let text, let failed, let exit, let empty):
            VStack(alignment: .leading, spacing: 6) {
                if let exit, exit != 0 {
                    ExitBadge(code: exit)
                }
                if empty {
                    Nothing(text: store.t("chatView.card.noOutput"))
                } else {
                    CodeCard {
                        Text(text)
                            .font(Theme.mono(12.5))
                            .foregroundStyle(failed ? Theme.destructive : Theme.muted)
                            .textSelection(.enabled)
                    }
                }
            }
        }
    }

    private func toneColor(_ tone: String) -> Color {
        switch tone {
        case "emerald": return Theme.emerald
        case "destructive": return Theme.destructive
        default: return Theme.muted
        }
    }

    private func patchBackground(_ kind: UiDiffKind) -> Color {
        switch kind {
        case .added: return Theme.diffAddedBg
        case .removed: return Theme.diffRemovedBg
        default: return Color.clear
        }
    }
}

/// What there is to see of a call: a command over what it printed, or its parts one under the other.
struct ToolPartsView: View {
    let call: UiCall
    @Environment(HootStore.self) private var store

    var body: some View {
        switch call.body {
        case .command(let purpose, let text, let output, let others):
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 4) {
                    if let purpose, !purpose.isEmpty {
                        Text(purpose).font(.system(size: 12)).foregroundStyle(Theme.muted)
                    }
                    ScrollView(.horizontal, showsIndicators: false) {
                        (Text("$ ").foregroundStyle(Theme.muted) + Text(text).foregroundStyle(Theme.foreground))
                            .font(Theme.mono(12.5))
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.codeBg)
                commandOutput(output)
                    .overlay(alignment: .bottom) {
                        Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                    }
                ForEach(Array(others.enumerated()), id: \.offset) { index, part in
                    PartView(part: part, call: call, index: index)
                }
            }
        case .files(let files, let allParts):
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(files.enumerated()), id: \.offset) { _, file in
                    Section {
                        if file.file != nil || file.lines != nil {
                            HStack(spacing: 8) {
                                if let path = file.file {
                                    FileName(path: path, color: Theme.muted)
                                }
                                if let lines = file.lines {
                                    lineCounts(lines)
                                }
                            }
                        }
                        ForEach(Array(file.parts.enumerated()), id: \.offset) { index, part in
                            PartView(part: part, call: call, index: index)
                        }
                    }
                }
                ForEach(Array(allParts.enumerated()), id: \.offset) { index, part in
                    PartView(part: part, call: call, index: index)
                }
            }
        case .parts(let parts):
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(parts.enumerated()), id: \.offset) { index, part in
                    PartView(part: part, call: call, index: index)
                }
            }
        }
    }

    private func lineCounts(_ lines: UiLineCount) -> some View {
        HStack(spacing: 4) {
            if lines.added > 0 {
                Text("+\(lines.added)").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.emerald)
            }
            if lines.removed > 0 {
                Text("-\(lines.removed)").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.destructive)
            }
        }
    }

    private func commandOutput(_ output: UiCommandOutput) -> some View {
        Section {
            HStack(spacing: 6) {
                Text(store.t("chatView.card.output"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.muted)
                if let exit = output.exit, exit != 0 {
                    ExitBadge(code: exit)
                }
            }
            switch output.state {
            case .text:
                CodeCard {
                    Text(output.text)
                        .font(Theme.mono(12.5))
                        .foregroundStyle(output.failed ? Theme.destructive : Theme.muted)
                        .textSelection(.enabled)
                }
            case .awaiting:
                if call.pictures == nil {
                    Nothing(text: store.t("chatView.card.awaitsOutput"))
                }
            case .empty:
                if call.pictures == nil {
                    Nothing(text: store.t("chatView.card.noOutput"))
                }
            }
        }
    }
}

/// All there is to see of a call the user is to allow, one part under the other.
struct WholePartsView: View {
    let call: UiCall

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(call.parts.enumerated()), id: \.offset) { index, part in
                PartView(part: part, call: call, index: index)
                    .overlay(alignment: .top) {
                        if index > 0 {
                            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                        }
                    }
            }
        }
    }
}

/// What the agent thought, in a subtle muted card that scrolls on its own.
struct ThoughtText: View {
    let blocks: [MdBlock]

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            MarkdownView(blocks: blocks)
                .opacity(0.9)
        }
        .frame(maxHeight: 260, alignment: .top)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

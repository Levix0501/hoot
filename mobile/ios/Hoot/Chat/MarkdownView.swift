import SwiftUI

private struct InlineStyle {
    var size: CGFloat = 15
    var weight: Font.Weight = .regular
    var color: Color = Theme.foreground
    var italic = false
    var strike = false
    var code = false
    var underline = false
    var link: URL?
}

private func appendInline(_ inlines: [MdInline], _ style: InlineStyle, into out: inout AttributedString) {
    for inline in inlines {
        switch inline {
        case .text(let text):
            appendRun(text, style, into: &out)
        case .strong(let children):
            var next = style
            next.weight = .semibold
            appendInline(children, next, into: &out)
        case .emphasis(let children):
            var next = style
            next.italic = true
            appendInline(children, next, into: &out)
        case .strikethrough(let children):
            var next = style
            next.strike = true
            appendInline(children, next, into: &out)
        case .code(let text):
            var next = style
            next.code = true
            appendRun(text, next, into: &out)
        case .link(let href, let children):
            var next = style
            if let url = URL(string: href), let scheme = url.scheme?.lowercased(),
                scheme == "http" || scheme == "https"
            {
                next.link = url
                next.color = Theme.calloutNote
                next.underline = true
            }
            appendInline(children, next, into: &out)
        case .image(let alt, _):
            var next = style
            next.color = Theme.calloutNote
            next.underline = true
            appendRun(alt.isEmpty ? "" : alt, next, into: &out)
        case .lineBreak:
            appendRun("\n", style, into: &out)
        }
    }
}

private func appendRun(_ text: String, _ style: InlineStyle, into out: inout AttributedString) {
    guard !text.isEmpty else { return }
    var run = AttributedString(text)
    var font: Font = style.code
        ? .custom(Theme.monoFontName, size: 13)
        : .system(size: style.size, weight: style.weight)
    if style.italic {
        font = font.italic()
    }
    run.font = font
    run.foregroundColor = style.color
    if style.code {
        run.backgroundColor = Theme.codeBg
    }
    if style.strike {
        run.strikethroughStyle = .single
    }
    if style.underline {
        run.underlineStyle = .single
    }
    if let url = style.link {
        run.link = url
    }
    out.append(run)
}

private func inlineText(
    _ inlines: [MdInline],
    size: CGFloat = 15,
    weight: Font.Weight = .regular,
    color: Color = Theme.foreground,
    selectable: Bool = true
) -> Text {
    var out = AttributedString()
    appendInline(inlines, InlineStyle(size: size, weight: weight, color: color), into: &out)
    return Text(out)
}

/// Native rendering of the Rust core's Markdown AST.
struct MarkdownView: View {
    let blocks: [MdBlock]
    var textSize: CGFloat = 15

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                blockView(block)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func blockView(_ block: MdBlock) -> AnyView {
        switch block {
        case .heading(let level, let inlines):
            let sizes: [CGFloat] = [20, 18, 16, 15, 14, 14]
            let index = min(5, max(0, Int(level) - 1))
            let size = sizes[index]
            return AnyView(
                inlineText(inlines, size: size, weight: .bold)
                    .lineSpacing(max(0, size * 0.35 - 4))
                    .textSelection(.enabled)
            )
        case .paragraph(let inlines):
            return AnyView(
                inlineText(inlines, size: textSize)
                    .lineSpacing(max(2, 22 - textSize * 1.15))
                    .textSelection(.enabled)
            )
        case .codeBlock(let language, let text):
            return AnyView(
                VStack(alignment: .leading, spacing: 6) {
                    if !language.isEmpty {
                        Text(language.uppercased())
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Theme.muted)
                    }
                    ScrollView(.horizontal, showsIndicators: false) {
                        Text(text)
                            .font(Theme.mono(13))
                            .lineSpacing(6)
                            .foregroundStyle(Theme.foreground)
                            .textSelection(.enabled)
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.codeBg)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
                )
            )
        case .blockquote(let inner):
            return AnyView(
                HStack(alignment: .top, spacing: 0) {
                    Rectangle().fill(Theme.border).frame(width: 2)
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(inner.enumerated()), id: \.offset) { _, child in
                            blockView(child)
                        }
                    }
                    .padding(.leading, 10)
                }
                .fixedSize(horizontal: false, vertical: true)
            )
        case .callout(let kind, let label, let inner):
            let color = calloutColor(kind)
            return AnyView(
                VStack(alignment: .leading, spacing: 6) {
                    Text(label)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(color)
                    ForEach(Array(inner.enumerated()), id: \.offset) { _, child in
                        blockView(child)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.codeBg)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .background(
                    UnevenRoundedRectangle(topLeadingRadius: 8, bottomLeadingRadius: 8, style: .continuous)
                        .fill(color)
                        .frame(width: 3),
                    alignment: .leading
                )
            )
        case .listBlock(let ordered, let start, let items):
            return AnyView(listView(ordered: ordered, start: start, items: items))
        case .table(let alignments, let headers, let rows):
            return AnyView(tableView(alignments: alignments, headers: headers, rows: rows))
        case .thematicBreak:
            return AnyView(
                Rectangle()
                    .fill(Theme.border)
                    .frame(height: 1 / UIScreen.main.scale)
                    .padding(.vertical, 4)
            )
        case .html(let text):
            return AnyView(
                Text(text)
                    .font(.system(size: textSize))
                    .lineSpacing(max(2, 22 - textSize * 1.15))
                    .foregroundStyle(Theme.muted)
                    .textSelection(.enabled)
            )
        }
    }

    private func listView(ordered: Bool, start: UInt64, items: [MdListItem]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                HStack(alignment: .top, spacing: 6) {
                    Group {
                        if let checked = item.taskChecked {
                            ZStack {
                                RoundedRectangle(cornerRadius: 3, style: .continuous)
                                    .fill(checked ? Theme.emerald : Color.clear)
                                RoundedRectangle(cornerRadius: 3, style: .continuous)
                                    .strokeBorder(checked ? Theme.emerald : Theme.muted, lineWidth: 1.5)
                                if checked {
                                    Text("✓")
                                        .font(.system(size: 10, weight: .bold))
                                        .foregroundStyle(Theme.background)
                                }
                            }
                            .frame(width: 14, height: 14)
                        } else {
                            Text(ordered ? "\(Int(start) + index)." : "•")
                                .font(.system(size: textSize))
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    .frame(minWidth: ordered ? 22 : 14, alignment: .center)
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(item.blocks.enumerated()), id: \.offset) { _, child in
                            blockView(child)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }

    private func tableView(
        alignments: [TableAlign],
        headers: [[MdInline]],
        rows: [[[MdInline]]]
    ) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top, spacing: 0) {
                    ForEach(Array(headers.enumerated()), id: \.offset) { index, cell in
                        tableCell(cell, header: true, first: index == 0, align: alignments[safe: index])
                    }
                }
                .background(Theme.codeBg)
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    HStack(alignment: .top, spacing: 0) {
                        ForEach(Array(row.enumerated()), id: \.offset) { index, cell in
                            tableCell(cell, header: false, first: index == 0, align: alignments[safe: index])
                        }
                    }
                    .overlay(alignment: .top) {
                        Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
            )
        }
    }

    private func tableCell(_ inlines: [MdInline], header: Bool, first: Bool, align: TableAlign?) -> some View {
        inlineText(inlines, size: textSize, weight: header ? .semibold : .regular)
            .multilineTextAlignment(textAlignment(align))
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .frame(minWidth: 90, maxWidth: 320, alignment: frameAlignment(align))
            .overlay(alignment: .leading) {
                if !first {
                    Rectangle().fill(Theme.border).frame(width: 1 / UIScreen.main.scale)
                }
            }
    }

    private func textAlignment(_ align: TableAlign?) -> TextAlignment {
        switch align {
        case .center: return .center
        case .right: return .trailing
        default: return .leading
        }
    }

    private func frameAlignment(_ align: TableAlign?) -> Alignment {
        switch align {
        case .center: return .center
        case .right: return .trailing
        default: return .leading
        }
    }

    private func calloutColor(_ kind: CalloutKind) -> Color {
        switch kind {
        case .note: return Theme.calloutNote
        case .tip: return Theme.calloutTip
        case .important: return Theme.calloutImportant
        case .warning: return Theme.calloutWarning
        case .caution: return Theme.calloutCaution
        }
    }
}

extension Array {
    subscript(safe index: Int) -> Element? {
        indices.contains(index) ? self[index] : nil
    }
}

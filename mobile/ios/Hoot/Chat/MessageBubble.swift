import SwiftUI

/// Strips the trailing `@path` picture names from a message's text.
func stripPictureNames(_ text: String, _ pictures: [String]) -> String {
    var out = text
    for path in pictures.reversed() {
        let escaped = NSRegularExpression.escapedPattern(for: path)
        let pattern = "(?:^|\\s)@(?:\"\(escaped)\"|\(escaped))$"
        guard let regex = try? NSRegularExpression(pattern: pattern) else { continue }
        let range = NSRange(out.startIndex..., in: out)
        if let match = regex.firstMatch(in: out, range: range), let found = Range(match.range, in: out) {
            out = String(out[..<found.lowerBound])
        }
    }
    return out
}

/// A simple wrapping layout for rows of chips.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var maxWidth: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            maxWidth = max(maxWidth, x - spacing)
        }
        return CGSize(width: proposal.width ?? maxWidth, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let width = bounds.width
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.minX + width {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

/// A message of the user's, fainter while it is on its way.
struct MessageBubble: View {
    let text: String
    let pictures: [String]
    var isSending: Bool = false

    private var shownText: String {
        stripPictureNames(text, pictures)
    }

    var body: some View {
        let display = shownText
        if !(display.isEmpty && pictures.isEmpty) {
            HStack {
                Spacer(minLength: 0)
                VStack(alignment: .leading, spacing: 6) {
                    if !pictures.isEmpty {
                        FlowLayout(spacing: 6) {
                            ForEach(Array(pictures.enumerated()), id: \.offset) { index, path in
                                PictureChip(name: pictureName(path, index: index))
                            }
                        }
                    }
                    if !display.isEmpty {
                        Text(display)
                            .font(.system(size: 15))
                            .lineSpacing(7)
                            .foregroundStyle(isSending ? Theme.muted : Theme.foreground)
                            .textSelection(.enabled)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Theme.bubble)
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .frame(maxWidth: UIScreen.main.bounds.width * 0.85, alignment: .leading)
            }
        }
    }

    private func pictureName(_ path: String, index: Int) -> String {
        path.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? path
    }
}

private struct PictureChip: View {
    let name: String

    var body: some View {
        HStack(spacing: 4) {
            IconView(name: "image", size: 13, color: Theme.muted)
            Text(name)
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted)
                .lineLimit(1)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 3)
        .frame(maxWidth: 180, alignment: .leading)
        .background(Theme.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

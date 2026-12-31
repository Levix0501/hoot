import SwiftUI

private let qrRows: [UInt32] = [
    0x1fca7f, 0x105b41, 0x17595d, 0x175a5d, 0x17535d, 0x105641, 0x1fd57f, 0x000100, 0x04f0be,
    0x02a50d, 0x054a81, 0x029f18, 0x11590a, 0x0014ad, 0x1fd231, 0x1052e8, 0x174f71, 0x174988,
    0x175dcf, 0x104510, 0x1fcb4d,
]

private struct PictureColors {
    let edge: Color
    let base: Color
    let screen: Color
    let dialog: Color
    let border: Color
    let text: Color
    let picked: Color
    let button: Color

    static let light = PictureColors(
        edge: Color(hex: 0xCFD0D4),
        base: Color(hex: 0xDCDDE0),
        screen: Color(hex: 0xF7F7F8),
        dialog: Color(hex: 0xFFFFFF),
        border: Color(red: 26 / 255, green: 28 / 255, blue: 31 / 255).opacity(0.1),
        text: Color(red: 26 / 255, green: 28 / 255, blue: 31 / 255).opacity(0.13),
        picked: Color(red: 26 / 255, green: 28 / 255, blue: 31 / 255).opacity(0.6),
        button: Color(red: 26 / 255, green: 28 / 255, blue: 31 / 255).opacity(0.06)
    )

    static let dark = PictureColors(
        edge: Color(hex: 0x4A4A4D),
        base: Color(hex: 0x38383A),
        screen: Color(hex: 0x101011),
        dialog: Color(hex: 0x232324),
        border: Color.white.opacity(0.09),
        text: Color.white.opacity(0.16),
        picked: Color.white.opacity(0.6),
        button: Color.white.opacity(0.07)
    )
}

/// A computer whose settings show a QR code, and a phone in front of it that scans the code.
struct PairingPictureView: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Canvas { context, size in
            let scale = size.width / 342
            context.scaleBy(x: scale, y: scale)
            let c = scheme == .dark ? PictureColors.dark : PictureColors.light
            draw(&context, c)
        }
        .aspectRatio(342 / 236, contentMode: .fit)
        .frame(maxWidth: 342)
    }

    private func draw(_ context: inout GraphicsContext, _ c: PictureColors) {
        let scale = 1.0
        let _ = scale

        // Computer body and screen.
        context.fill(
            roundedRect(10, 34, 252, 166, tl: 12, tr: 12),
            with: .color(c.edge)
        )
        context.fill(
            roundedRect(13.5, 37.5, 245, 162.5, tl: 8.5, tr: 8.5),
            with: .color(c.screen)
        )
        context.fill(
            roundedRect(0, 200, 272, 10, bl: 7, br: 7),
            with: .color(c.base)
        )

        // Settings list items.
        item(&context, y: 57, width: 34, color: c.text)
        item(&context, y: 71, width: 44, color: c.text)
        context.fill(Path(roundedRect: CGRect(x: 21, y: 81, width: 66, height: 13), cornerRadius: 3.5), with: .color(c.button))
        item(&context, y: 85, width: 40, color: c.picked)
        item(&context, y: 99, width: 38, color: c.text)
        item(&context, y: 113, width: 30, color: c.text)
        item(&context, y: 127, width: 42, color: c.text)

        // Dialog with the QR code.
        let dialog = Path(roundedRect: CGRect(x: 97.5, y: 50.5, width: 117, height: 137), cornerRadius: 9)
        context.fill(dialog, with: .color(c.dialog))
        context.stroke(dialog, with: .color(c.border), lineWidth: 1)
        context.fill(Path(roundedRect: CGRect(x: 107, y: 60, width: 46, height: 4), cornerRadius: 2), with: .color(c.picked))
        drawQr(&context, x: 156, y: 114, size: 78, border: scheme == .light ? c.border : nil)
        context.fill(Path(roundedRect: CGRect(x: 133, y: 163, width: 46, height: 14), cornerRadius: 4.5), with: .color(c.button))
        context.fill(Path(roundedRect: CGRect(x: 143, y: 168, width: 26, height: 4), cornerRadius: 2), with: .color(c.picked))

        // Phone.
        context.fill(Path(roundedRect: CGRect(x: 220, y: 4, width: 114, height: 230), cornerRadius: 23), with: .color(c.edge))
        context.fill(Path(roundedRect: CGRect(x: 223.5, y: 7.5, width: 107, height: 223), cornerRadius: 19.5), with: .color(Color(hex: 0x0B0B0C)))
        context.fill(Path(roundedRect: CGRect(x: 263, y: 13, width: 28, height: 8), cornerRadius: 4), with: .color(.black))
        context.fill(Path(ellipseIn: CGRect(x: 239 - 7.5, y: 35 - 7.5, width: 15, height: 15)), with: .color(Color.white.opacity(0.16)))
        var cross = Path()
        cross.move(to: CGPoint(x: 236.5, y: 32.5))
        cross.addLine(to: CGPoint(x: 241.5, y: 37.5))
        cross.move(to: CGPoint(x: 241.5, y: 32.5))
        cross.addLine(to: CGPoint(x: 236.5, y: 37.5))
        context.stroke(cross, with: .color(.white), style: StrokeStyle(lineWidth: 1.2, lineCap: .round))

        context.drawLayer { layer in
            layer.opacity = 0.92
            layer.translateBy(x: 277, y: 122)
            layer.rotate(by: .degrees(-6))
            layer.translateBy(x: -277, y: -122)
            drawQr(&layer, x: 277, y: 122, size: 44, border: nil)
        }

        // Viewfinder corners.
        let corners = viewfinderPath()
        context.stroke(corners, with: .color(.white), style: StrokeStyle(lineWidth: 2, lineCap: .round))

        context.fill(Path(roundedRect: CGRect(x: 259, y: 223, width: 36, height: 2.5), cornerRadius: 1.25), with: .color(Color.white.opacity(0.6)))
    }

    private func item(_ context: inout GraphicsContext, y: CGFloat, width: CGFloat, color: Color) {
        context.fill(Path(roundedRect: CGRect(x: 26, y: y, width: 5, height: 5), cornerRadius: 1.5), with: .color(color))
        context.fill(Path(roundedRect: CGRect(x: 36, y: y + 0.5, width: width, height: 4), cornerRadius: 2), with: .color(color))
    }

    private func roundedRect(
        _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat,
        tl: CGFloat = 0, tr: CGFloat = 0, bl: CGFloat = 0, br: CGFloat = 0
    ) -> Path {
        Path(
            roundedRect: CGRect(x: x, y: y, width: w, height: h),
            cornerRadii: RectangleCornerRadii(topLeading: tl, bottomLeading: bl, bottomTrailing: br, topTrailing: tr)
        )
    }

    private func drawQr(_ context: inout GraphicsContext, x: CGFloat, y: CGFloat, size: CGFloat, border: Color?) {
        let originX = x - size / 2
        let originY = y - size / 2
        let card = Path(roundedRect: CGRect(x: originX, y: originY, width: size, height: size), cornerRadius: size / 15)
        context.fill(card, with: .color(.white))
        if let border {
            context.stroke(card, with: .color(border), lineWidth: 1)
        }
        let margin = size / 10
        let unit = (size - 2 * margin) / 21
        var modules = Path()
        for (rowIndex, row) in qrRows.enumerated() {
            for column in 0..<21 where (row >> (20 - column)) & 1 != 0 {
                modules.addRect(
                    CGRect(
                        x: originX + margin + CGFloat(column) * unit,
                        y: originY + margin + CGFloat(rowIndex) * unit,
                        width: unit * 1.05,
                        height: unit * 1.05
                    )
                )
            }
        }
        context.fill(modules, with: .color(Color(hex: 0x1A1C1F)))
    }

    private func viewfinderPath() -> Path {
        var path = Path()
        func arc(_ center: CGPoint, from start: CGFloat, to end: CGFloat) {
            let steps = 10
            for step in 1...steps {
                let angle = start + (end - start) * CGFloat(step) / CGFloat(steps)
                let point = CGPoint(x: center.x + 7 * cos(angle), y: center.y + 7 * sin(angle))
                path.addLine(to: point)
            }
        }
        path.move(to: CGPoint(x: 242, y: 101))
        path.addLine(to: CGPoint(x: 242, y: 94))
        arc(CGPoint(x: 249, y: 94), from: .pi, to: 1.5 * .pi)
        path.addLine(to: CGPoint(x: 256, y: 87))
        path.move(to: CGPoint(x: 298, y: 87))
        path.addLine(to: CGPoint(x: 305, y: 87))
        arc(CGPoint(x: 305, y: 94), from: 1.5 * .pi, to: 2 * .pi)
        path.addLine(to: CGPoint(x: 312, y: 101))
        path.move(to: CGPoint(x: 312, y: 143))
        path.addLine(to: CGPoint(x: 312, y: 150))
        arc(CGPoint(x: 305, y: 150), from: 0, to: 0.5 * .pi)
        path.addLine(to: CGPoint(x: 298, y: 157))
        path.move(to: CGPoint(x: 256, y: 157))
        path.addLine(to: CGPoint(x: 249, y: 157))
        arc(CGPoint(x: 249, y: 150), from: 0.5 * .pi, to: .pi)
        path.addLine(to: CGPoint(x: 242, y: 143))
        return path
    }
}

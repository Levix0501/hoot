import SwiftUI
import UIKit

/// The desktop's colors as the phone shows them, light and dark.
enum Theme {
    static let background = adaptive(light: 0xFFFFFF, dark: 0x181818)
    static let foreground = adaptive(light: 0x1A1C1F, dark: 0xFFFFFF)
    static let muted = adaptive(light: rgba(26, 28, 31, 0.50), dark: rgba(255, 255, 255, 0.50))
    static let faint = adaptive(light: rgba(26, 28, 31, 0.30), dark: rgba(255, 255, 255, 0.30))
    static let accent = adaptive(light: rgba(26, 28, 31, 0.053), dark: rgba(255, 255, 255, 0.078))
    static let border = adaptive(light: rgba(26, 28, 31, 0.078), dark: rgba(255, 255, 255, 0.084))
    static let field = adaptive(light: rgba(26, 28, 31, 0.040), dark: rgba(255, 255, 255, 0.060))
    static let destructive = adaptive(light: 0xDC3B2F, dark: 0xF47272)
    static let ring = SwiftUI.Color(hex: 0x3D83F2)
    static let idle = SwiftUI.Color(hex: 0x00BC7D)
    static let waiting = SwiftUI.Color(hex: 0xFE9A00)
    static let error = SwiftUI.Color(hex: 0xFB2C36)
    static let done = SwiftUI.Color(hex: 0x339CFF)
    static let offline = adaptive(light: rgba(26, 28, 31, 0.25), dark: rgba(255, 255, 255, 0.25))
    static let card = adaptive(light: 0xFFFFFF, dark: 0x202020)
    static let bubble = adaptive(light: rgba(26, 28, 31, 0.055), dark: rgba(255, 255, 255, 0.080))
    static let codeBg = adaptive(light: rgba(26, 28, 31, 0.040), dark: rgba(255, 255, 255, 0.055))
    static let primary = adaptive(light: 0x1A1C1F, dark: 0xFFFFFF)
    static let primaryForeground = adaptive(light: 0xFFFFFF, dark: 0x181818)
    static let emerald = adaptive(light: 0x059669, dark: 0x34D399)
    static let amber = adaptive(light: 0xD97706, dark: 0xFBBF24)
    static let diffAddedBg = adaptive(light: rgba(16, 185, 129, 0.12), dark: rgba(52, 211, 153, 0.14))
    static let diffRemovedBg = adaptive(light: rgba(220, 59, 47, 0.11), dark: rgba(244, 114, 114, 0.15))
    static let calloutNote = adaptive(light: 0x2563EB, dark: 0x60A5FA)
    static let calloutTip = adaptive(light: 0x059669, dark: 0x34D399)
    static let calloutImportant = adaptive(light: 0x7C3AED, dark: 0xA78BFA)
    static let calloutWarning = adaptive(light: 0xD97706, dark: 0xFBBF24)
    static let calloutCaution = adaptive(light: 0xDC3B2F, dark: 0xF47272)

    static let monospaced = Font.system(size: 13, weight: .regular, design: .monospaced)
    static let monoFontName = "Menlo"

    static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        .custom(monoFontName, size: size).weight(weight)
    }
}

/// A color from a 24-bit hex value.
private func rgba(_ hex: UInt32, _ alpha: CGFloat) -> UIColor {
    UIColor(
        red: CGFloat((hex >> 16) & 0xff) / 255,
        green: CGFloat((hex >> 8) & 0xff) / 255,
        blue: CGFloat(hex & 0xff) / 255,
        alpha: alpha
    )
}

private func rgb(_ hex: UInt32) -> UIColor {
    rgba(hex, 1)
}

private func adaptive(light: UIColor, dark: UIColor) -> Color {
    Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark ? dark : light
    })
}

private func adaptive(light: UInt32, dark: UInt32) -> Color {
    adaptive(light: rgb(light), dark: rgb(dark))
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xff) / 255,
            green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255,
            alpha: 1
        )
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(uiColor: UIColor(hex: hex))
    }
}

private func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat) -> UIColor {
    UIColor(red: r / 255, green: g / 255, blue: b / 255, alpha: a)
}

extension View {
    /// A hairline of the shared border color.
    func hairline(top: Bool = false, bottom: Bool = false) -> some View {
        overlay(alignment: .top) {
            if top {
                Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
            }
        }
        .overlay(alignment: .bottom) {
            if bottom {
                Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
            }
        }
    }
}

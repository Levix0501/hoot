import SwiftUI

/// Hugeicons' free icons exported as template images, as the app names them.
enum Icons {
    static func resource(_ name: String) -> String {
        "ic_" + name.replacingOccurrences(of: "-", with: "_")
    }
}

/// One of the app's vector icons, tinted by `color`.
struct IconView: View {
    let name: String
    var size: CGFloat = 18
    let color: Color
    /// Fills the shape, as the stop button's square does.
    var fill: Bool = false

    var body: some View {
        if fill && name == "square" {
            let side = size * 16 / 24
            RoundedRectangle(cornerRadius: side * 0.22, style: .continuous)
                .fill(color)
                .frame(width: side, height: side)
                .frame(width: size, height: size)
        } else {
            Image(Icons.resource(name))
                .renderingMode(.template)
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .frame(width: size, height: size)
                .foregroundStyle(color)
        }
    }
}

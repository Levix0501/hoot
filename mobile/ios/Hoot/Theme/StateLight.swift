import SwiftUI

/// The desktop's spinner: an open ring turning steadily, in step with every
/// other one; still when the system reduces motion.
struct SpinnerView: View {
    var size: CGFloat
    var color: Color
    var opacity: Double = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if reduceMotion {
            IconView(name: "loader-circle", size: size, color: color).opacity(opacity)
        } else {
            TimelineView(.animation) { context in
                let seconds = context.date.timeIntervalSinceReferenceDate
                let turn = seconds - floor(seconds)
                IconView(name: "loader-circle", size: size, color: color)
                    .rotationEffect(.degrees(turn * 360))
                    .opacity(opacity)
            }
        }
    }
}

/// Evaluates the y of a cubic-bezier(0.4, 0, 0.6, 1) timing curve at x.
private func pulseEase(_ x: Double) -> Double {
    let clamped = min(max(x, 0), 1)
    var low = 0.0
    var high = 1.0
    var t = clamped
    for _ in 0..<24 {
        t = (low + high) / 2
        let xAt = 3 * (1 - t) * (1 - t) * t * 0.4 + 3 * (1 - t) * t * t * 0.6 + t * t * t
        if xAt < clamped {
            low = t
        } else {
            high = t
        }
    }
    return 3 * (1 - t) * t * t + t * t * t
}

/// The pulse's progress in 0...1 for the fraction of a second since a whole second.
private func pulseValue(_ phase: Double) -> Double {
    if phase < 0.5 {
        return pulseEase(phase / 0.5)
    }
    return 1 - pulseEase((phase - 0.5) / 0.5)
}

/// The amber dot of a session waiting for the user, dimming and lighting up
/// in step with every other one on a shared one-second clock.
struct WaitingDot: View {
    var color: Color = Theme.waiting
    var size: CGFloat = 8
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if reduceMotion {
            Circle().fill(color).frame(width: size, height: size)
        } else {
            TimelineView(.animation) { context in
                let seconds = context.date.timeIntervalSinceReferenceDate
                let phase = seconds - floor(seconds)
                Circle()
                    .fill(color)
                    .frame(width: size, height: size)
                    .opacity(1 - 0.5 * pulseValue(phase))
            }
        }
    }
}

/// A session's light, as the desktop shows it, in a place as wide whatever the state.
struct StateLightView: View {
    let state: String

    var body: some View {
        ZStack {
            switch state {
            case "starting":
                SpinnerView(size: 12, color: Theme.muted)
            case "working":
                SpinnerView(size: 12, color: Theme.foreground, opacity: 0.7)
            case "waiting":
                WaitingDot(color: Theme.waiting)
            case "done":
                dot(Theme.done)
            case "idle", "running":
                dot(Theme.idle)
            case "error", "ended-unexpectedly":
                dot(Theme.error)
            case "ended":
                Circle()
                    .strokeBorder(Theme.muted, lineWidth: 1.5)
                    .frame(width: 8, height: 8)
            case "offline":
                dot(Theme.offline)
            default:
                EmptyView()
            }
        }
        .frame(width: 14, height: 14)
    }

    private func dot(_ color: Color) -> some View {
        Circle().fill(color).frame(width: 8, height: 8)
    }
}

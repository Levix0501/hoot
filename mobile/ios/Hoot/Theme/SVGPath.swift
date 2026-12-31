import SwiftUI

/// Parses SVG path data into a SwiftUI `Path`, supporting the commands the
/// agents' marks use: M/L/H/V/C/S/Q/T/A/Z, absolute and relative.
enum SVGPath {
    private static let lock = NSLock()
    private static var cache: [String: Path] = [:]

    static func cached(_ d: String) -> Path {
        lock.lock()
        if let hit = cache[d] {
            lock.unlock()
            return hit
        }
        lock.unlock()
        let parsed = parse(d)
        lock.lock()
        cache[d] = parsed
        lock.unlock()
        return parsed
    }

    private struct Scanner {
        let chars: [Character]
        var index = 0

        mutating func skipSeparators() {
            while index < chars.count {
                let c = chars[index]
                if c == " " || c == "," || c == "\n" || c == "\t" || c == "\r" {
                    index += 1
                } else {
                    break
                }
            }
        }

        mutating func readCommand() -> Character? {
            skipSeparators()
            guard index < chars.count, chars[index].isLetter else { return nil }
            let c = chars[index]
            index += 1
            return c
        }

        mutating func hasNumber() -> Bool {
            skipSeparators()
            guard index < chars.count else { return false }
            let c = chars[index]
            return c.isNumber || c == "-" || c == "+" || c == "."
        }

        mutating func number() -> CGFloat {
            skipSeparators()
            var text = ""
            if index < chars.count, chars[index] == "-" || chars[index] == "+" {
                text.append(chars[index])
                index += 1
            }
            var seenDot = false
            while index < chars.count {
                let c = chars[index]
                if c.isNumber {
                    text.append(c)
                    index += 1
                } else if c == ".", !seenDot {
                    seenDot = true
                    text.append(c)
                    index += 1
                } else {
                    break
                }
            }
            if index < chars.count, chars[index] == "e" || chars[index] == "E" {
                var j = index + 1
                var suffix = "e"
                if j < chars.count, chars[j] == "-" || chars[j] == "+" {
                    suffix.append(chars[j])
                    j += 1
                }
                var digits = ""
                while j < chars.count, chars[j].isNumber {
                    digits.append(chars[j])
                    j += 1
                }
                if !digits.isEmpty {
                    text += suffix + digits
                    index = j
                }
            }
            return CGFloat(Double(text) ?? 0)
        }

        mutating func flag() -> Bool {
            skipSeparators()
            guard index < chars.count else { return false }
            let c = chars[index]
            if c == "0" || c == "1" {
                index += 1
                return c == "1"
            }
            return false
        }
    }

    private struct State {
        var current = CGPoint.zero
        var subpathStart = CGPoint.zero
        var lastControl: CGPoint?
        var lastCommand: Character = " "
    }

    static func parse(_ d: String) -> Path {
        var path = Path()
        var scanner = Scanner(chars: Array(d))
        var state = State()
        var command: Character = " "
        var first = true

        func point(_ x: CGFloat, _ y: CGFloat, relative: Bool) -> CGPoint {
            relative
                ? CGPoint(x: state.current.x + x, y: state.current.y + y)
                : CGPoint(x: x, y: y)
        }

        while true {
            if let next = scanner.readCommand() {
                command = next
            } else if scanner.hasNumber() {
                if command == "M" { command = "L" }
                else if command == "m" { command = "l" }
                else if command == "Z" || command == "z" { break }
            } else {
                break
            }
            let relative = command.isLowercase
            let upper = Character(command.uppercased())
            if first {
                first = false
            }
            switch upper {
            case "M":
                let x = scanner.number()
                let y = scanner.number()
                let to = point(x, y, relative: relative)
                path.move(to: to)
                state.current = to
                state.subpathStart = to
                state.lastControl = nil
                if relative { command = "l" } else { command = "L" }
            case "L":
                let to = point(scanner.number(), scanner.number(), relative: relative)
                path.addLine(to: to)
                state.current = to
                state.lastControl = nil
            case "H":
                let x = scanner.number()
                let to = CGPoint(x: relative ? state.current.x + x : x, y: state.current.y)
                path.addLine(to: to)
                state.current = to
                state.lastControl = nil
            case "V":
                let y = scanner.number()
                let to = CGPoint(x: state.current.x, y: relative ? state.current.y + y : y)
                path.addLine(to: to)
                state.current = to
                state.lastControl = nil
            case "C":
                let c1 = point(scanner.number(), scanner.number(), relative: relative)
                let c2 = point(scanner.number(), scanner.number(), relative: relative)
                let to = point(scanner.number(), scanner.number(), relative: relative)
                path.addCurve(to: to, control1: c1, control2: c2)
                state.current = to
                state.lastControl = c2
            case "S":
                let c1: CGPoint
                if state.lastCommand == "C" || state.lastCommand == "S", let last = state.lastControl {
                    c1 = CGPoint(x: 2 * state.current.x - last.x, y: 2 * state.current.y - last.y)
                } else {
                    c1 = state.current
                }
                let c2 = point(scanner.number(), scanner.number(), relative: relative)
                let to = point(scanner.number(), scanner.number(), relative: relative)
                path.addCurve(to: to, control1: c1, control2: c2)
                state.current = to
                state.lastControl = c2
            case "Q":
                let control = point(scanner.number(), scanner.number(), relative: relative)
                let to = point(scanner.number(), scanner.number(), relative: relative)
                path.addQuadCurve(to: to, control: control)
                state.current = to
                state.lastControl = control
            case "T":
                let control: CGPoint
                if state.lastCommand == "Q" || state.lastCommand == "T", let last = state.lastControl {
                    control = CGPoint(x: 2 * state.current.x - last.x, y: 2 * state.current.y - last.y)
                } else {
                    control = state.current
                }
                let to = point(scanner.number(), scanner.number(), relative: relative)
                path.addQuadCurve(to: to, control: control)
                state.current = to
                state.lastControl = control
            case "A":
                let rx = scanner.number()
                let ry = scanner.number()
                let rotation = scanner.number()
                let large = scanner.flag()
                let sweep = scanner.flag()
                let to = point(scanner.number(), scanner.number(), relative: relative)
                addArc(&path, from: state.current, to: to, rx: rx, ry: ry, rotation: rotation, large: large, sweep: sweep)
                state.current = to
                state.lastControl = nil
            case "Z":
                path.closeSubpath()
                state.current = state.subpathStart
                state.lastControl = nil
            default:
                return path
            }
            state.lastCommand = upper
        }
        return path
    }

    /// Adds an elliptical arc as a polyline, following the SVG endpoint parameterization.
    private static func addArc(
        _ path: inout Path,
        from p0: CGPoint,
        to p1: CGPoint,
        rx rxIn: CGFloat,
        ry ryIn: CGFloat,
        rotation: CGFloat,
        large: Bool,
        sweep: Bool
    ) {
        if rxIn == 0 || ryIn == 0 || (p0.x == p1.x && p0.y == p1.y) {
            if p0.x != p1.x || p0.y != p1.y { path.addLine(to: p1) }
            return
        }
        let phi = rotation * .pi / 180
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let dx = (p0.x - p1.x) / 2
        let dy = (p0.y - p1.y) / 2
        let x1p = cosPhi * dx + sinPhi * dy
        let y1p = -sinPhi * dx + cosPhi * dy
        var rx = abs(rxIn)
        var ry = abs(ryIn)
        let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if lambda > 1 {
            let scale = sqrt(lambda)
            rx *= scale
            ry *= scale
        }
        let rx2 = rx * rx
        let ry2 = ry * ry
        let x1p2 = x1p * x1p
        let y1p2 = y1p * y1p
        let numerator = max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
        let denominator = rx2 * y1p2 + ry2 * x1p2
        let factor = (denominator == 0 ? 0 : sqrt(numerator / denominator)) * (large == sweep ? -1 : 1)
        let cxp = factor * rx * y1p / ry
        let cyp = -factor * ry * x1p / rx
        let cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2
        let cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2
        let ux = (x1p - cxp) / rx
        let uy = (y1p - cyp) / ry
        let vx = (-x1p - cxp) / rx
        let vy = (-y1p - cyp) / ry
        let theta1 = atan2(uy, ux)
        var delta = atan2(ux * vy - uy * vx, ux * vx + uy * vy)
        if !sweep && delta > 0 { delta -= 2 * .pi }
        if sweep && delta < 0 { delta += 2 * .pi }
        let steps = max(2, Int(ceil(abs(delta) / (.pi / 24))))
        for step in 1...steps {
            let t = theta1 + delta * CGFloat(step) / CGFloat(steps)
            let ct = cos(t)
            let st = sin(t)
            let x = cx + rx * ct * cosPhi - ry * st * sinPhi
            let y = cy + rx * ct * sinPhi + ry * st * cosPhi
            if step == steps {
                path.addLine(to: p1)
            } else {
                path.addLine(to: CGPoint(x: x, y: y))
            }
        }
    }
}

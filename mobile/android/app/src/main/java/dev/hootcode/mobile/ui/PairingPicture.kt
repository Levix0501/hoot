package dev.hootcode.mobile.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp
import dev.hootcode.mobile.theme.LocalHootColors

private class ComputerPalette(
    val edge: Color,
    val base: Color,
    val screen: Color,
    val dialog: Color,
    val border: Color,
    val text: Color,
    val picked: Color,
    val button: Color,
)

private val LIGHT = ComputerPalette(
    edge = Color(0xFFCFD0D4),
    base = Color(0xFFDCDDE0),
    screen = Color(0xFFF7F7F8),
    dialog = Color(0xFFFFFFFF),
    border = Color(26, 28, 31, 26),
    text = Color(26, 28, 31, 33),
    picked = Color(26, 28, 31, 153),
    button = Color(26, 28, 31, 15),
)

private val DARK = ComputerPalette(
    edge = Color(0xFF4A4A4D),
    base = Color(0xFF38383A),
    screen = Color(0xFF101011),
    dialog = Color(0xFF232324),
    border = Color(255, 255, 255, 23),
    text = Color(255, 255, 255, 41),
    picked = Color(255, 255, 255, 153),
    button = Color(255, 255, 255, 18),
)

/** The QR code's 21 rows, with a bit for each of its 21 columns. */
private val QR_ROWS = intArrayOf(
    0x1fca7f, 0x105b41, 0x17595d, 0x175a5d, 0x17535d, 0x105641, 0x1fd57f, 0x000100, 0x04f0be,
    0x02a50d, 0x054a81, 0x029f18, 0x11590a, 0x0014ad, 0x1fd231, 0x1052e8, 0x174f71, 0x174988,
    0x175dcf, 0x104510, 0x1fcb4d,
)

private val QR_PATH: Path by lazy {
    val path = Path()
    for (y in QR_ROWS.indices) {
        for (x in QR_ROWS.indices) {
            if ((QR_ROWS[y] shr (20 - x)) and 1 == 1) {
                path.moveTo(x.toFloat(), y.toFloat())
                path.lineTo(x + 1.05f, y.toFloat())
                path.lineTo(x + 1.05f, y + 1.05f)
                path.lineTo(x.toFloat(), y + 1.05f)
                path.close()
            }
        }
    }
    path
}

private fun svgPath(d: String): Path = PathParser().parsePathString(d).toPath()

private fun DrawScope.rect(x: Float, y: Float, w: Float, h: Float, rx: Float, color: Color, s: Float) {
    if (rx > 0f) {
        drawRoundRect(
            color = color,
            topLeft = Offset(x * s, y * s),
            size = Size(w * s, h * s),
            cornerRadius = CornerRadius(rx * s, rx * s),
        )
    } else {
        drawRect(color = color, topLeft = Offset(x * s, y * s), size = Size(w * s, h * s))
    }
}

private fun DrawScope.strokeRect(
    x: Float,
    y: Float,
    w: Float,
    h: Float,
    rx: Float,
    color: Color,
    s: Float,
    width: Float = 1f,
) {
    drawRoundRect(
        color = color,
        topLeft = Offset(x * s, y * s),
        size = Size(w * s, h * s),
        cornerRadius = CornerRadius(rx * s, rx * s),
        style = Stroke(width = width * s),
    )
}

private fun DrawScope.line(x: Float, y: Float, width: Float, color: Color, s: Float) {
    rect(x, y, width, 4f, 2f, color, s)
}

private fun DrawScope.item(y: Float, width: Float, color: Color, s: Float) {
    rect(26f, y, 5f, 5f, 1.5f, color, s)
    line(36f, y + 0.5f, width, color, s)
}

private fun DrawScope.path(d: String, fill: Color, s: Float) {
    withTransform({ scale(s, s, pivot = Offset.Zero) }) {
        drawPath(svgPath(d), fill)
    }
}

private fun DrawScope.strokePath(d: String, color: Color, width: Float, s: Float, alpha: Float = 1f) {
    val path = svgPath(d)
    withTransform({ scale(s, s, pivot = Offset.Zero) }) {
        drawPath(
            path,
            color,
            alpha = alpha,
            style = Stroke(width = width, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}

private fun DrawScope.qrCode(x: Float, y: Float, size: Float, border: Color?, s: Float, alpha: Float = 1f) {
    val margin = size / 10f
    val left = (x - size / 2f) * s
    val top = (y - size / 2f) * s
    val side = size * s
    drawRoundRect(
        color = Color.White,
        topLeft = Offset(left, top),
        size = Size(side, side),
        cornerRadius = CornerRadius(size / 15f * s, size / 15f * s),
        alpha = alpha,
    )
    if (border != null) {
        drawRoundRect(
            color = border,
            topLeft = Offset((x - size / 2f) * s, (y - size / 2f) * s),
            size = Size(side, side),
            cornerRadius = CornerRadius(size / 15f * s, size / 15f * s),
            style = Stroke(width = s),
            alpha = alpha,
        )
    }
    val inner = (size - 2f * margin) * s
    withTransform({
        translate(left + margin * s, top + margin * s)
        scale(inner / 21f, inner / 21f, pivot = Offset.Zero)
    }) {
        drawPath(QR_PATH, Color(0xFF1A1C1F), alpha = alpha)
    }
}

/**
 * A computer whose settings show a QR code, and a phone in front of it that
 * scans the code.
 */
@Composable
fun PairingPicture() {
    val scheme = LocalHootColors.current.scheme
    val palette = if (scheme == "dark") DARK else LIGHT
    val paths = remember {
        mapOf(
            "edge" to svgPath("M22 34h228a12 12 0 0 1 12 12v154H10V46a12 12 0 0 1 12-12z"),
            "screen" to svgPath("M22 37.5h228a8.5 8.5 0 0 1 8.5 8.5v154h-245V46a8.5 8.5 0 0 1 8.5-8.5z"),
            "base" to svgPath("M0 200h272v3a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7z"),
            "cross" to svgPath("M236.5 32.5l5 5M241.5 32.5l-5 5"),
            "brackets" to svgPath(
                "M242 101v-7a7 7 0 0 1 7-7h7M298 87h7a7 7 0 0 1 7 7v7" +
                    "M312 143v7a7 7 0 0 1-7 7h-7M256 157h-7a7 7 0 0 1-7-7v-7",
            ),
        )
    }
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .widthIn(max = 342.dp)
            .aspectRatio(342f / 236f),
    ) {
        val s = size.width / 342f
        fun scaled(path: Path, color: Color) {
            withTransform({ scale(s, s, pivot = Offset.Zero) }) { drawPath(path, color) }
        }
        scaled(paths.getValue("edge"), palette.edge)
        scaled(paths.getValue("screen"), palette.screen)
        scaled(paths.getValue("base"), palette.base)
        item(57f, 34f, palette.text, s)
        item(71f, 44f, palette.text, s)
        rect(21f, 81f, 66f, 13f, 3.5f, palette.button, s)
        item(85f, 40f, palette.picked, s)
        item(99f, 38f, palette.text, s)
        item(113f, 30f, palette.text, s)
        item(127f, 42f, palette.text, s)
        rect(97.5f, 50.5f, 117f, 137f, 9f, palette.dialog, s)
        strokeRect(97.5f, 50.5f, 117f, 137f, 9f, palette.border, s)
        line(107f, 60f, 46f, palette.picked, s)
        qrCode(156f, 114f, 78f, if (scheme == "light") palette.border else null, s)
        rect(133f, 163f, 46f, 14f, 4.5f, palette.button, s)
        line(143f, 168f, 26f, palette.picked, s)

        rect(220f, 4f, 114f, 230f, 23f, palette.edge, s)
        rect(223.5f, 7.5f, 107f, 223f, 19.5f, Color(0xFF0B0B0C), s)
        rect(263f, 13f, 28f, 8f, 4f, Color.Black, s)
        drawCircle(
            color = Color(255, 255, 255, 41),
            radius = 7.5f * s,
            center = Offset(239f * s, 35f * s),
        )
        withTransform({ scale(s, s, pivot = Offset.Zero) }) {
            drawPath(
                paths.getValue("cross"),
                Color.White,
                style = Stroke(width = 1.2f, cap = StrokeCap.Round),
            )
        }
        rotate(degrees = -6f, pivot = Offset(277f * s, 122f * s)) {
            qrCode(277f, 122f, 44f, null, s, alpha = 0.92f)
        }
        withTransform({ scale(s, s, pivot = Offset.Zero) }) {
            drawPath(
                paths.getValue("brackets"),
                Color.White,
                style = Stroke(width = 2f, cap = StrokeCap.Round),
            )
        }
        rect(259f, 223f, 36f, 2.5f, 1.25f, Color(255, 255, 255, 153), s)
    }
}

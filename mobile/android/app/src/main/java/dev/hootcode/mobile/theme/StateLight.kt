package dev.hootcode.mobile.theme

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.floor
import kotlin.math.max

/** The frame time of the app's global animation clock, in nanoseconds. */
val LocalMotionFrame = compositionLocalOf<State<Long>> { mutableLongStateOf(0L) }

/** Whether the system asks for less motion (animator duration scale is zero). */
val LocalReducedMotion = compositionLocalOf { false }

private fun cubicEase(x: Float): Float {
    if (x <= 0f) return 0f
    if (x >= 1f) return 1f
    val x1 = 0.4f
    val x2 = 0.6f
    var low = 0f
    var high = 1f
    var t = x
    repeat(20) {
        val mt = 1f - t
        val bx = 3f * mt * mt * t * x1 + 3f * mt * t * t * x2 + t * t * t
        if (bx < x) low = t else high = t
        t = (low + high) / 2f
    }
    val mt = 1f - t
    // y1 = 0, y2 = 1
    return 3f * mt * t * t + t * t * t
}

/** The opacity of a waiting dot at frame time `nanos`: half a second down, half back up. */
private fun pulseAlpha(nanos: Long): Float {
    val p = (nanos % 1_000_000_000L).toFloat() / 1_000_000_000f
    return if (p < 0.5f) 1f - 0.5f * cubicEase(p * 2f) else 0.5f + 0.5f * cubicEase((p - 0.5f) * 2f)
}

/** The desktop's spinner, an open ring turning at a steady pace in step with every other one. */
@Composable
fun Spinner(size: Dp, color: Color, opacity: Float = 1f) {
    val frame = LocalMotionFrame.current
    val reduced = LocalReducedMotion.current
    Image(
        painter = painterResource(iconRes("loader-circle")),
        contentDescription = null,
        modifier = Modifier
            .size(size)
            .graphicsLayer {
                alpha = opacity
                if (!reduced) {
                    rotationZ = (frame.value % 1_000_000_000L).toFloat() / 1_000_000_000f * 360f
                }
            },
        colorFilter = ColorFilter.tint(color),
    )
}

/** The amber dot of a session waiting for the user, pulsing in step with every other one. */
@Composable
fun WaitingDot(color: Color) {
    val frame = LocalMotionFrame.current
    val reduced = LocalReducedMotion.current
    Box(
        Modifier
            .size(8.dp)
            .graphicsLayer { alpha = if (reduced) 1f else pulseAlpha(frame.value) }
            .background(color, CircleShape),
    )
}

@Composable
private fun SolidDot(color: Color) {
    Box(Modifier.size(8.dp).background(color, CircleShape))
}

/** A session's light, as the desktop shows it, in a place as wide whatever the state. */
@Composable
fun StateLight(state: String, modifier: Modifier = Modifier) {
    val colors = LocalHootColors.current
    Box(modifier.size(14.dp), contentAlignment = Alignment.Center) {
        when (state) {
            "starting" -> Spinner(12.dp, colors.muted)
            "working" -> Spinner(12.dp, colors.foreground, opacity = 0.7f)
            "waiting" -> WaitingDot(colors.waiting)
            "done" -> SolidDot(colors.done)
            "idle", "running" -> SolidDot(colors.idle)
            "error", "ended-unexpectedly" -> SolidDot(colors.error)
            "ended" -> Box(
                Modifier
                    .size(8.dp)
                    .border(1.5.dp, colors.muted, CircleShape),
            )
            "offline" -> SolidDot(colors.offline)
            else -> {}
        }
    }
}

/**
 * How long something takes so far, told again each second, or each tenth of
 * one in its first minute if `inTenths`, from the shared animation clock.
 */
@Composable
fun rememberElapsed(ms: Double, since: Double?, inTenths: Boolean): Double {
    val frame = LocalMotionFrame.current
    val live by remember(ms, since, inTenths) {
        derivedStateOf {
            if (since == null) {
                ms
            } else {
                val now = frame.value / 1_000_000.0
                val delta = max(0.0, now - since)
                val every = if (inTenths && ms + delta < 60_000.0) 100.0 else 1_000.0
                ms + floor(delta / every) * every
            }
        }
    }
    return live
}

/** The shared clock value as elapsed milliseconds between two frame times. */
@Composable
fun frameMillis(): Double = LocalMotionFrame.current.value / 1_000_000.0

private fun Modifier.unusedDraw(): Modifier = drawBehind {}

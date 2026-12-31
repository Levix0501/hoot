package dev.hootcode.mobile.theme

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.hootcode.mobile.R

private val ICONS: Map<String, Int> = mapOf(
    "plus" to R.drawable.ic_plus,
    "arrow-up" to R.drawable.ic_arrow_up,
    "arrow-down" to R.drawable.ic_arrow_down,
    "x" to R.drawable.ic_x,
    "git-branch" to R.drawable.ic_git_branch,
    "folder" to R.drawable.ic_folder,
    "square-terminal" to R.drawable.ic_square_terminal,
    "loader-circle" to R.drawable.ic_loader_circle,
    "scan-qr-code" to R.drawable.ic_scan_qr_code,
    "square" to R.drawable.ic_square,
    "check" to R.drawable.ic_check,
    "chevron-down" to R.drawable.ic_chevron_down,
    "chevron-right" to R.drawable.ic_chevron_right,
    "chevron-up" to R.drawable.ic_chevron_up,
    "file-text" to R.drawable.ic_file_text,
    "circle-check" to R.drawable.ic_circle_check,
    "alert-circle" to R.drawable.ic_alert_circle,
    "brain" to R.drawable.ic_brain,
    "bot" to R.drawable.ic_bot,
    "edit" to R.drawable.ic_edit,
    "trash" to R.drawable.ic_trash,
    "search" to R.drawable.ic_search,
    "globe" to R.drawable.ic_globe,
    "list-todo" to R.drawable.ic_list_todo,
    "check-list" to R.drawable.ic_check_list,
    "question" to R.drawable.ic_question,
    "sparkles" to R.drawable.ic_sparkles,
    "wrench" to R.drawable.ic_wrench,
    "shield" to R.drawable.ic_shield,
    "pencil" to R.drawable.ic_pencil,
    "wand" to R.drawable.ic_wand,
    "zap" to R.drawable.ic_zap,
    "clock" to R.drawable.ic_clock,
    "image" to R.drawable.ic_image,
)

fun iconRes(name: String): Int = ICONS[name] ?: R.drawable.ic_wrench

@Composable
fun IconView(
    name: String,
    size: Dp = 18.dp,
    color: Color,
    modifier: Modifier = Modifier,
    rotation: Float = 0f,
) {
    Image(
        painter = painterResource(iconRes(name)),
        contentDescription = null,
        modifier = modifier
            .size(size)
            .graphicsRotation(rotation),
        colorFilter = ColorFilter.tint(color),
    )
}

private fun Modifier.graphicsRotation(degrees: Float): Modifier =
    if (degrees == 0f) this else this.rotate(degrees)

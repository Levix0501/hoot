package dev.hootcode.mobile.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.HootColors
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner

/** The header of a screen: a back chevron, the title and trailing actions. */
@Composable
fun HootHeader(
    title: @Composable RowScope.() -> Unit = {},
    onBack: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val colors = LocalHootColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.background)
            .statusBarsPadding()
            .height(56.dp)
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .clickable(onClick = onBack),
                contentAlignment = Alignment.Center,
            ) {
                IconView("chevron-right", 22.dp, colors.foreground, rotation = 180f)
            }
        }
        Row(
            modifier = Modifier
                .weight(1f)
                .padding(start = if (onBack == null) 12.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically,
            content = title,
        )
        Row(
            modifier = Modifier.padding(end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            content = trailing,
        )
    }
}

/** The one thing to do on a page, across its foot. */
@Composable
fun PillButton(
    label: String,
    icon: String? = null,
    onPress: () -> Unit,
    disabled: Boolean = false,
    busy: Boolean = false,
) {
    val colors = LocalHootColors.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val enabled = !disabled && !busy
    val alpha = if (disabled) 0.3f else if (pressed && enabled) 0.8f else 1f
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clip(RoundedCornerShape(26.dp))
            .background(colors.foreground)
            .alpha(alpha)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                onClick = onPress,
            )
            .padding(horizontal = 24.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (busy) {
            Spinner(20.dp, colors.background)
        } else {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (icon != null) IconView(icon, 22.dp, colors.background)
                Text(
                    text = label,
                    color = colors.background,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

/** Another way than the page's own, under its button. */
@Composable
fun OtherWayButton(label: String, onPress: () -> Unit, disabled: Boolean = false) {
    val colors = LocalHootColors.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .clickable(
                    interactionSource = interaction,
                    indication = null,
                    enabled = !disabled,
                    onClick = onPress,
                )
                .padding(horizontal = 16.dp, vertical = 14.dp),
        ) {
            Text(
                text = label,
                color = colors.muted,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.alpha(if (pressed) 0.5f else 1f),
            )
        }
    }
}

/** A list of choices from the bottom of a dialog, as Android's Alert actions are. */
@Composable
fun ChoiceDialog(
    options: List<String>,
    onPick: (Int) -> Unit,
    onDismiss: () -> Unit,
    title: String? = null,
    destructiveIndex: Int? = null,
) {
    val colors = LocalHootColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {},
        title = title?.let {
            {
                Text(it, fontSize = 18.sp, fontWeight = FontWeight.Medium, color = colors.foreground)
            }
        },
        text = {
            Column {
                options.forEachIndexed { index, option ->
                    Text(
                        text = option,
                        fontSize = 16.sp,
                        color = if (index == destructiveIndex) colors.destructive else colors.foreground,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                onDismiss()
                                onPick(index)
                            }
                            .padding(vertical = 12.dp, horizontal = 4.dp),
                    )
                }
            }
        },
        containerColor = colors.card,
        textContentColor = colors.foreground,
        titleContentColor = colors.foreground,
        shape = RoundedCornerShape(14.dp),
    )
}

/** A two-action confirmation dialog. */
@Composable
fun ConfirmDialog(
    title: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
    dismissLabel: String? = null,
) {
    val colors = LocalHootColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(title, fontSize = 18.sp, fontWeight = FontWeight.Medium, color = colors.foreground)
        },
        confirmButton = {
            TextButton(onClick = {
                onDismiss()
                onConfirm()
            }) {
                Text(
                    confirmLabel,
                    color = if (destructive) colors.destructive else colors.foreground,
                    fontWeight = FontWeight.Medium,
                )
            }
        },
        dismissButton = if (dismissLabel != null) {
            {
                TextButton(onClick = onDismiss) {
                    Text(dismissLabel, color = colors.muted)
                }
            }
        } else {
            null
        },
        containerColor = colors.card,
        textContentColor = colors.foreground,
        titleContentColor = colors.foreground,
        shape = RoundedCornerShape(14.dp),
    )
}

/** A small pressable round icon button. */
@Composable
fun IconButtonView(
    icon: String,
    size: Int = 22,
    color: Color,
    onClick: () -> Unit,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    rotation: Float = 0f,
) {
    Box(
        modifier = modifier
            .size(44.dp)
            .clip(RoundedCornerShape(22.dp))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                enabled = enabled,
                onClick = onClick,
            )
            .alpha(if (enabled) 1f else 0.4f),
        contentAlignment = Alignment.Center,
    ) {
        IconView(icon, size.dp, color, rotation = rotation)
    }
}

/** Text that follows the shared colors, used in plain labels. */
@Composable
fun labelColors(): HootColors = LocalHootColors.current

/** A row that shows the accent background while pressed. */
@Composable
fun Modifier.rowClick(onClick: () -> Unit, highlight: Color): Modifier {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    return this
        .background(if (pressed) highlight else Color.Transparent)
        .clickable(interactionSource = interaction, indication = null, onClick = onClick)
}

/** A dialog that says what went wrong, with one way to close it. */
@Composable
fun MessageDialog(title: String, message: String, onDismiss: () -> Unit) {
    val colors = LocalHootColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(title, fontSize = 18.sp, fontWeight = FontWeight.Medium, color = colors.foreground)
        },
        text = {
            if (message.isNotEmpty()) {
                Text(message, fontSize = 15.sp, color = colors.muted)
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("OK", color = colors.foreground, fontWeight = FontWeight.Medium)
            }
        },
        containerColor = colors.card,
        textContentColor = colors.foreground,
        titleContentColor = colors.foreground,
        shape = RoundedCornerShape(14.dp),
    )
}

/** The Activity a context is inside, for permission and window APIs. */
fun Context.findActivity(): Activity? {
    var context: Context? = this
    while (context is ContextWrapper) {
        if (context is Activity) return context
        context = context.baseContext
    }
    return null
}

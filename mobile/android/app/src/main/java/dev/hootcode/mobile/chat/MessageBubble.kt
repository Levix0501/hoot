package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors

/** A message of the user's, fainter while it is on its way. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MessageBubble(text: String, pictures: List<String>, sending: Boolean = false) {
    val colors = LocalHootColors.current
    if (text.isEmpty() && pictures.isEmpty()) return
    val names = pictures.map { path ->
        path.split('/', '\\').lastOrNull { it.isNotEmpty() } ?: path
    }
    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val maxBubble = maxWidth * 0.85f
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = maxBubble)
                    .clip(RoundedCornerShape(18.dp))
                    .background(colors.bubble)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (pictures.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        pictures.forEachIndexed { index, _ ->
                            Row(
                                modifier = Modifier
                                    .widthIn(max = 180.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(colors.codeBg)
                                    .border(Hairline, colors.border, RoundedCornerShape(8.dp))
                                    .padding(horizontal = 6.dp, vertical = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                IconView("image", 13.dp, colors.muted)
                                Text(
                                    text = names[index],
                                    color = colors.muted,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                if (text.isNotEmpty()) {
                    SelectionContainer {
                        Text(
                            text = text,
                            color = if (sending) colors.muted else colors.foreground,
                            fontSize = 15.sp,
                            lineHeight = 22.sp,
                        )
                    }
                }
            }
        }
    }
}

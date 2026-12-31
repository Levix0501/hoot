package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.WaitingDot
import dev.hootcode.mobile.ui.rowClick
import dev.hootcode.mobile.uniffi.UiAnswer
import dev.hootcode.mobile.uniffi.UiApprovalCard

/** What the agent asks to be allowed: all of what it is to do, and under that the ways to answer. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ApprovalCard(vm: HootViewModel, computerId: String, sessionId: String, card: UiApprovalCard) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    var sent by remember(card.askId) { mutableStateOf(false) }
    fun give(answer: UiAnswer) {
        if (sent) return
        sent = true
        engine.answerAsk(computerId, sessionId, card.askId, answer)
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .alpha(if (sent) 0.5f else 1f)
            .clip(RoundedCornerShape(14.dp))
            .background(colors.card)
            .border(Hairline, colors.border, RoundedCornerShape(14.dp)),
    ) {
        Column(
            modifier = Modifier
                .heightIn(max = 260.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            card.calls.forEachIndexed { index, entry ->
                Column {
                    if (index > 0) {
                        Box(
                            modifier = Modifier.fillMaxWidth().height(Hairline).background(colors.border),
                        )
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(modifier = Modifier.padding(top = 5.dp)) {
                            WaitingDot(colors.amber)
                        }
                        Text(
                            text = entry.call.name,
                            color = colors.foreground,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            lineHeight = 19.sp,
                        )
                        Text(
                            text = entry.subject,
                            color = colors.muted,
                            fontSize = 13.sp,
                            lineHeight = 19.sp,
                            modifier = Modifier.weight(1f),
                        )
                        entry.agent?.let { agent ->
                            Text(
                                text = agent,
                                color = colors.muted,
                                fontSize = 11.sp,
                                lineHeight = 19.sp,
                            )
                        }
                    }
                    if (entry.call.parts.isNotEmpty()) {
                        Box(
                            modifier = Modifier.fillMaxWidth().drawBehind {
                                drawLine(
                                    colors.border,
                                    Offset(0f, 0f),
                                    Offset(size.width, 0f),
                                    Hairline.toPx(),
                                )
                            },
                        ) {
                            WholeParts(entry.call, engine)
                        }
                    }
                }
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .drawBehind {
                    drawLine(
                        colors.border,
                        Offset(0f, 0f),
                        Offset(size.width, 0f),
                        Hairline.toPx(),
                    )
                }
                .padding(horizontal = 10.dp, vertical = 10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .height(34.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .rowClick(
                            {
                                give(UiAnswer(allow = false, always = null, answers = emptyMap(), mode = null))
                            },
                            colors.accent,
                        )
                        .padding(horizontal = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(engine.text("chatView.deny"), color = colors.foreground, fontSize = 14.sp)
                }
                Spacer(modifier = Modifier.weight(1f))
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        val alwaysLabel = card.alwaysLabel
                        if (alwaysLabel != null) {
                            Box(
                                modifier = Modifier
                                    .heightIn(min = 34.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .border(Hairline, colors.border, RoundedCornerShape(8.dp))
                                    .clickable {
                                        give(
                                            UiAnswer(
                                                allow = true,
                                                always = true,
                                                answers = emptyMap(),
                                                mode = null,
                                            ),
                                        )
                                    }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = alwaysLabel,
                                    color = colors.foreground,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 3,
                                )
                            }
                        }
                        Box(
                            modifier = Modifier
                                .height(34.dp)
                                .clip(RoundedCornerShape(17.dp))
                                .background(colors.primary)
                                .clickable {
                                    give(
                                        UiAnswer(
                                            allow = true,
                                            always = null,
                                            answers = emptyMap(),
                                            mode = null,
                                        ),
                                    )
                                }
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = engine.text("chatView.allow"),
                                color = colors.primaryForeground,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Suppress("unused")
private val transparent = Color.Transparent

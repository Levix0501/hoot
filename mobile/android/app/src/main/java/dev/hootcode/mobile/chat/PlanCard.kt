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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.WaitingDot
import dev.hootcode.mobile.ui.ChoiceDialog
import dev.hootcode.mobile.ui.rowClick
import dev.hootcode.mobile.uniffi.UiAnswer
import dev.hootcode.mobile.uniffi.UiMode
import dev.hootcode.mobile.uniffi.UiPlanCard
import kotlinx.coroutines.launch

/**
 * The plan the agent asks about, and the ways to answer it: approve it, in
 * the mode picked where there are several, say no, or write what to change.
 * Once approved or over it folds into one line that can show it again.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PlanCard(vm: HootViewModel, computerId: String, sessionId: String, card: UiPlanCard) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    var opened by remember(card.id) { mutableStateOf(false) }
    var answer by remember(card.id, card.ask?.askId) { mutableStateOf<Pair<Boolean, String?>?>(null) }
    var pickedMode by remember(card.id, card.ask?.askId) { mutableStateOf<String?>(null) }
    var showModes by remember { mutableStateOf(false) }
    val ask = card.ask
    val isApproved = card.approved || answer?.first == true
    val folds = isApproved || card.over
    val isAsked = ask != null && !card.over && answer == null
    val isOpen = !folds || opened
    val selectedMode: UiMode? = ask?.modes?.firstOrNull { it.id == pickedMode }
        ?: ask?.modes?.firstOrNull()
    val savedDraft = ask?.draft ?: ""
    var draft by remember(card.id, ask?.askId) { mutableStateOf(savedDraft) }
    LaunchedEffect(savedDraft) {
        if (savedDraft != draft) draft = savedDraft
    }
    val writes = draft.trim().isNotEmpty()
    val wentToLabel = if (!card.approved && answer?.second != null) engine.modeName(answer!!.second!!) else card.modeLabel

    fun approve(mode: UiMode?) {
        if (answer != null || ask == null) return
        answer = true to mode?.id
        engine.answerAsk(
            computerId,
            sessionId,
            ask.askId,
            UiAnswer(allow = true, always = null, answers = emptyMap(), mode = mode?.id),
        )
    }

    fun deny() {
        if (answer != null || ask == null) return
        answer = false to null
        engine.answerAsk(
            computerId,
            sessionId,
            ask.askId,
            UiAnswer(allow = false, always = null, answers = emptyMap(), mode = null),
        )
    }

    fun send() {
        if (writes) scope.launch { engine.sendPlanMessage(computerId, sessionId) }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(colors.card)
            .border(Hairline, colors.border, RoundedCornerShape(14.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (isAsked) {
                WaitingDot(colors.amber)
            } else {
                IconView(
                    if (isApproved) "circle-check" else "list-todo",
                    15.dp,
                    if (isApproved) colors.emerald else colors.muted,
                )
            }
            Text(
                text = engine.text(if (isApproved) "chatView.planApproved" else "chatView.plan"),
                color = colors.foreground,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
            if (isApproved) {
                if (wentToLabel != null) {
                    Text(wentToLabel, color = colors.muted, fontSize = 12.sp)
                }
            } else if (card.version != null) {
                Text(
                    text = engine.formatText("chatView.planVersion", listOf(card.version.toString())),
                    color = colors.muted,
                    fontSize = 12.sp,
                )
            }
            Spacer(modifier = Modifier.weight(1f))
            if (folds) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .rowClick({ opened = !opened }, colors.accent)
                        .padding(horizontal = 4.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(
                        text = engine.text(if (opened) "chatView.hidePlan" else "chatView.showPlan"),
                        color = colors.muted,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    IconView(if (opened) "chevron-up" else "chevron-down", 13.dp, colors.muted)
                }
            }
        }
        if (isOpen) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .drawBehind {
                        drawLine(
                            colors.border,
                            Offset(0f, 0f),
                            Offset(size.width, 0f),
                            Hairline.toPx(),
                        )
                    },
            ) {
                Column(
                    modifier = Modifier
                        .heightIn(max = 320.dp)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    MarkdownBlocks(card.blocks)
                }
            }
        }
        if (isAsked && ask != null) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .drawBehind {
                        drawLine(
                            colors.border,
                            Offset(0f, 0f),
                            Offset(size.width, 0f),
                            Hairline.toPx(),
                        )
                    },
            ) {
                Box(modifier = Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 10.dp, bottom = 4.dp)) {
                    BasicTextField(
                        value = draft,
                        onValueChange = { text ->
                            draft = text
                            engine.setDraft(computerId, ask.draftKey, text)
                        },
                        textStyle = TextStyle(color = colors.foreground, fontSize = 14.sp, lineHeight = 20.sp),
                        cursorBrush = SolidColor(colors.foreground),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 42.dp, max = 100.dp),
                        decorationBox = { inner ->
                            Box(contentAlignment = Alignment.TopStart) {
                                if (draft.isEmpty()) {
                                    Text(
                                        text = engine.text("chatView.changePlan"),
                                        color = colors.muted,
                                        fontSize = 14.sp,
                                        lineHeight = 20.sp,
                                    )
                                }
                                inner()
                            }
                        },
                    )
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 10.dp, end = 10.dp, top = 4.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (!writes) {
                        Box(
                            modifier = Modifier
                                .height(34.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .rowClick({ deny() }, colors.accent)
                                .padding(horizontal = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = engine.text(
                                    if (ask.stops) "common.cancel" else "chatView.keepPlanning",
                                ),
                                color = colors.foreground,
                                fontSize = 14.sp,
                            )
                        }
                    }
                    Spacer(modifier = Modifier.weight(1f))
                    Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            itemVerticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (selectedMode != null) {
                                Row(
                                    modifier = Modifier
                                        .height(30.dp)
                                        .clip(RoundedCornerShape(15.dp))
                                        .border(Hairline, colors.border, RoundedCornerShape(15.dp))
                                        .rowClick({ showModes = true }, colors.accent)
                                        .padding(horizontal = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    IconView(selectedMode.icon, 13.dp, colors.muted)
                                    Text(
                                        text = selectedMode.name,
                                        color = colors.muted,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                    )
                                    IconView("chevron-down", 12.dp, colors.muted)
                                }
                            }
                            if (writes && ask.takesWords) {
                                Box(
                                    modifier = Modifier
                                        .height(34.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .border(Hairline, colors.border, RoundedCornerShape(8.dp))
                                        .rowClick(
                                            {
                                                approve(selectedMode)
                                                send()
                                            },
                                            colors.accent,
                                        )
                                        .padding(horizontal = 12.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = engine.text("chatView.approveAndSend"),
                                        color = colors.foreground,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                    )
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .height(34.dp)
                                    .clip(RoundedCornerShape(17.dp))
                                    .background(colors.primary)
                                    .clickable {
                                        if (writes) send() else approve(selectedMode)
                                    }
                                    .padding(horizontal = 16.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = engine.text(
                                        if (writes) "chatView.send" else "chatView.approvePlan",
                                    ),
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
    if (showModes && ask != null) {
        val modes = ask.modes
        ChoiceDialog(
            options = modes.map { if (it.id == selectedMode?.id) "${it.name} ✓" else it.name },
            onPick = { index -> pickedMode = modes.getOrNull(index)?.id },
            onDismiss = { showModes = false },
        )
    }
}

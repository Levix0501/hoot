package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.ui.rowClick
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.UiAnswer
import dev.hootcode.mobile.uniffi.UiAskedQuestion
import dev.hootcode.mobile.uniffi.UiQuestionOption
import dev.hootcode.mobile.uniffi.UiQuestionsCard

private fun wordsOf(
    question: UiAskedQuestion,
    answer: String,
    engine: HootEngine,
): String {
    val (labels, own) = pickedIn(question, answer)
    val shown = labels.mapNotNull { label ->
        question.options.firstOrNull { it.label == label }?.shownLabel ?: label
    }
    val said = (shown + own).filter { it.isNotEmpty() }
    return if (said.isEmpty()) {
        engine.text("chatView.unanswered")
    } else {
        said.joinToString(engine.text("chatView.betweenNames"))
    }
}

@Composable
private fun OptionLabel(option: UiQuestionOption, engine: HootEngine) {
    val colors = LocalHootColors.current
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Text(option.shownLabel, color = colors.foreground, fontSize = 14.sp, lineHeight = 20.sp)
        if (option.isRecommended) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(colors.accent)
                    .padding(horizontal = 5.dp, vertical = 1.dp),
            ) {
                Text(
                    text = engine.text("chatView.recommended"),
                    color = colors.muted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }
}

@Composable
private fun AnsweredBlock(
    question: UiAskedQuestion,
    answer: String,
    expanded: Boolean,
    onToggle: () -> Unit,
    engine: HootEngine,
) {
    val colors = LocalHootColors.current
    val (labels, own) = pickedIn(question, answer)
    val isAnswered = answer != ""
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .drawBehind {
                drawLine(colors.border, Offset(0f, 0f), Offset(size.width, 0f), Hairline.toPx())
            },
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggle)
                .padding(horizontal = 12.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            IconView(
                if (isAnswered) "circle-check" else "question",
                15.dp,
                if (isAnswered) colors.emerald else colors.muted,
            )
            Text(
                text = question.title,
                color = colors.muted,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 150.dp),
            )
            Text(
                text = wordsOf(question, answer, engine),
                color = if (isAnswered) colors.foreground else colors.muted,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.End,
                modifier = Modifier.weight(1f),
            )
            IconView(if (expanded) "chevron-up" else "chevron-down", 13.dp, colors.muted)
        }
        if (expanded) {
            Column(
                modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (question.showHeader) {
                    MarkdownBlocks(question.blocks)
                }
                question.options.forEach { option ->
                    val isPicked = option.label in labels
                    Row(
                        modifier = Modifier.alpha(if (isPicked) 1f else 0.55f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(modifier = Modifier.width(18.dp).padding(top = 2.dp), contentAlignment = Alignment.Center) {
                            if (isPicked) {
                                IconView("check", 13.dp, colors.emerald)
                            } else {
                                Box(
                                    modifier = Modifier
                                        .width(10.dp)
                                        .height(10.dp)
                                        .border(1.5.dp, colors.border, CircleShape),
                                )
                            }
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            OptionLabel(option, engine)
                            if (option.description.isNotEmpty()) {
                                Text(
                                    option.description,
                                    color = colors.muted,
                                    fontSize = 12.sp,
                                    lineHeight = 17.sp,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                        }
                    }
                }
                if (own.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.width(18.dp).padding(top = 2.dp), contentAlignment = Alignment.Center) {
                            IconView("pencil", 13.dp, colors.emerald)
                        }
                        Text(own, color = colors.foreground, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun PreviewBox(question: UiAskedQuestion, labels: List<String>) {
    val colors = LocalHootColors.current
    val pickedAt = question.options.indexOfFirst { it.preview != null && it.label in labels }
    val index = if (pickedAt != -1) pickedAt else question.options.indexOfFirst { it.preview != null }
    if (index == -1) return
    val preview = question.options[index].preview ?: return
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 6.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(colors.codeBg)
            .border(Hairline, colors.border, RoundedCornerShape(8.dp))
            .padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (preview.lang.isNotEmpty()) {
            Text(
                preview.lang.uppercase(),
                color = colors.muted,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
            )
        }
        Box(modifier = Modifier.horizontalScroll(rememberScrollState())) {
            Column(modifier = Modifier.heightIn(max = 180.dp).verticalScroll(rememberScrollState())) {
                Text(
                    preview.code,
                    color = colors.foreground,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp,
                )
            }
        }
    }
}

/**
 * What the agent asks the user, as a card: the questions they answer one at
 * a time while it is asked, and a collapsible summary of what they answered.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuestionsCard(vm: HootViewModel, computerId: String, sessionId: String, card: UiQuestionsCard) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val askKey = card.askId ?: -1L
    var progress by remember(card.id, askKey) { mutableStateOf(begin(askKey, card.questions)) }
    var said by remember(card.id, askKey) { mutableStateOf<List<String>?>(null) }
    var expanded by remember(card.id, askKey) { mutableStateOf<Set<Int>>(emptySet()) }
    val told = card.answers ?: said
    val isAsked = card.asking && told == null && !card.over

    if (card.passes && !isAsked) return

    if (!isAsked) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(colors.card)
                .border(Hairline, colors.border, RoundedCornerShape(14.dp)),
        ) {
            card.questions.forEachIndexed { index, question ->
                AnsweredBlock(
                    question = question,
                    answer = told?.getOrNull(index) ?: "",
                    expanded = index in expanded,
                    onToggle = {
                        expanded = if (index in expanded) expanded - index else expanded + index
                    },
                    engine = engine,
                )
            }
        }
        return
    }

    val questions = card.questions
    val at = progress.at
    val question = questions.getOrNull(at)
    val isSingle = questions.size == 1
    val currentAnswers = answersOf(questions, progress)
    val isAnswered = currentAnswers.any { it.isNotEmpty() }

    fun finish(all: List<String>?) {
        if (!isAsked) return
        val askId = card.askId ?: return
        val chosen = all ?: questions.map { "" }
        said = chosen
        val answer = if (all == null) {
            UiAnswer(allow = false, always = null, answers = emptyMap(), mode = null)
        } else {
            val answers = buildMap {
                questions.forEachIndexed { index, each ->
                    val given = chosen.getOrNull(index) ?: ""
                    if (given.isNotEmpty()) put(each.question, given)
                }
            }
            UiAnswer(allow = true, always = null, answers = answers, mode = null)
        }
        engine.answerAsk(computerId, sessionId, askId, answer)
    }

    fun choose(label: String) {
        if (question == null) return
        val next = picked(questions, progress, label)
        if (!question.several) {
            if (isSingle) {
                progress = next
                finish(answersOf(questions, next))
            } else {
                progress = next.copy(at = nextOf(questions, next))
            }
        } else {
            progress = next
        }
    }

    fun goOn() {
        if (question != null && !isSingle) {
            progress = progress.copy(at = nextOf(questions, progress))
        } else if (isAnswered) {
            finish(currentAnswers)
        }
    }

    val own = question?.let { progress.given.getOrNull(at)?.own } ?: ""
    val labels = question?.let { progress.given.getOrNull(at)?.labels } ?: emptyList()
    val showGoOn = question != null && (question.several || own.trim().isNotEmpty())
    val isLast = question == null || isSingle
    val canGoOn = !isLast || isAnswered
    val goOnLabel = engine.text(if (isLast) "chatView.submit" else "chatView.nextQuestion")
    val headerLine = buildList {
        questions.forEach { add(it.title) }
        add(engine.text("chatView.submit"))
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(colors.card)
            .border(Hairline, colors.border, RoundedCornerShape(14.dp)),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            if (!isSingle) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .drawBehind {
                            drawLine(
                                colors.border,
                                Offset(0f, size.height),
                                Offset(size.width, size.height),
                                Hairline.toPx(),
                            )
                        }
                        .horizontalScroll(rememberScrollState())
                        .padding(start = 8.dp, end = 44.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    headerLine.forEachIndexed { index, title ->
                        val active = index == at
                        val titleAnswered = index < questions.size && currentAnswers.getOrNull(index)?.isNotEmpty() == true
                        Box(
                            modifier = Modifier
                                .height(40.dp)
                                .clickable { progress = progress.copy(at = index) }
                                .padding(horizontal = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = title,
                                    color = if (active) colors.foreground else colors.muted,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 140.dp),
                                )
                                if (titleAnswered) {
                                    IconView("check", 12.dp, colors.emerald)
                                }
                            }
                            if (active) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.BottomCenter)
                                        .fillMaxWidth()
                                        .height(2.dp)
                                        .background(colors.primary),
                                )
                            }
                        }
                    }
                }
            }
            if (question == null) {
                Column(modifier = Modifier.padding(top = 6.dp, bottom = 4.dp)) {
                    questions.forEachIndexed { index, each ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Text(
                                text = each.title,
                                color = colors.muted,
                                fontSize = 13.sp,
                                maxLines = 1,
                                modifier = Modifier.weight(0.35f),
                            )
                            Text(
                                text = wordsOf(each, currentAnswers.getOrNull(index) ?: "", engine),
                                color = if (currentAnswers.getOrNull(index).isNullOrEmpty()) colors.muted else colors.foreground,
                                fontSize = 13.sp,
                                lineHeight = 19.sp,
                                modifier = Modifier.weight(0.65f),
                            )
                        }
                    }
                    Row(
                        modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .height(34.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .rowClick({ finish(null) }, colors.accent)
                                .padding(horizontal = 12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(engine.text("common.cancel"), color = colors.foreground, fontSize = 14.sp)
                        }
                        Box(
                            modifier = Modifier
                                .height(34.dp)
                                .clip(RoundedCornerShape(17.dp))
                                .background(colors.primary)
                                .alpha(if (!canGoOn) 0.4f else 1f)
                                .clickable(enabled = canGoOn) { finish(currentAnswers) }
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                engine.text("chatView.submit"),
                                color = colors.primaryForeground,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            } else {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(
                                start = 14.dp,
                                end = if (isSingle) 36.dp else 14.dp,
                                top = 12.dp,
                                bottom = 6.dp,
                            ),
                    ) {
                        MarkdownBlocks(question.blocks)
                    }
                    Column(modifier = Modifier.padding(start = 6.dp, end = 6.dp, bottom = 6.dp)) {
                        question.options.forEach { option ->
                            val selected = option.label in labels
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .rowClick({ choose(option.label) }, colors.accent)
                                    .padding(horizontal = 8.dp, vertical = 9.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(
                                    modifier = Modifier.width(20.dp).padding(top = 1.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    if (question.several) {
                                        Box(
                                            modifier = Modifier
                                                .width(18.dp)
                                                .height(18.dp)
                                                .clip(RoundedCornerShape(4.dp))
                                                .background(if (selected) colors.primary else Color.Transparent)
                                                .border(
                                                    1.5.dp,
                                                    if (selected) colors.primary else colors.border,
                                                    RoundedCornerShape(4.dp),
                                                ),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            if (selected) {
                                                Text(
                                                    "✓",
                                                    color = colors.primaryForeground,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    lineHeight = 14.sp,
                                                )
                                            }
                                        }
                                    } else {
                                        Box(
                                            modifier = Modifier
                                                .width(18.dp)
                                                .height(18.dp)
                                                .border(2.dp, if (selected) colors.primary else colors.border, CircleShape),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            if (selected) {
                                                Box(
                                                    modifier = Modifier
                                                        .width(8.dp)
                                                        .height(8.dp)
                                                        .background(colors.primary, CircleShape),
                                                )
                                            }
                                        }
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    OptionLabel(option, engine)
                                    if (option.description.isNotEmpty()) {
                                        Text(
                                            option.description,
                                            color = colors.muted,
                                            fontSize = 12.sp,
                                            lineHeight = 17.sp,
                                            modifier = Modifier.padding(top = 2.dp),
                                        )
                                    }
                                }
                            }
                        }
                        PreviewBox(question, labels)
                    }
                    if (question.current == null) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .drawBehind {
                                    drawLine(colors.border, Offset(0f, 0f), Offset(size.width, 0f), Hairline.toPx())
                                }
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                        ) {
                            BasicTextField(
                                value = own,
                                onValueChange = { text ->
                                    progress = written(questions, progress, text)
                                },
                                textStyle = TextStyle(color = colors.foreground, fontSize = 14.sp, lineHeight = 20.sp),
                                cursorBrush = SolidColor(colors.foreground),
                                modifier = Modifier.fillMaxWidth().heightIn(min = 24.dp, max = 100.dp),
                                decorationBox = { inner ->
                                    Box(contentAlignment = Alignment.TopStart) {
                                        if (own.isEmpty()) {
                                            Text(
                                                engine.text("chatView.ownAnswer"),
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
                    }
                    if (showGoOn) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .drawBehind {
                                    drawLine(colors.border, Offset(0f, 0f), Offset(size.width, 0f), Hairline.toPx())
                                }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.End,
                        ) {
                            Box(
                                modifier = Modifier
                                    .height(34.dp)
                                    .clip(RoundedCornerShape(17.dp))
                                    .background(colors.primary)
                                    .alpha(if (!canGoOn) 0.4f else 1f)
                                    .clickable(enabled = canGoOn) { goOn() }
                                    .padding(horizontal = 16.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    goOnLabel,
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
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = if (isSingle) 10.dp else 9.dp, end = 8.dp)
                .width(30.dp)
                .height(30.dp)
                .clip(CircleShape)
                .clickable { finish(null) },
            contentAlignment = Alignment.Center,
        ) {
            IconView("x", 18.dp, colors.muted)
        }
    }
}

@Suppress("unused")
private val italic = FontStyle.Italic

package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.uniffi.MdBlock
import dev.hootcode.mobile.uniffi.UiEntry
import dev.hootcode.mobile.uniffi.UiNotice

fun entryKey(entry: UiEntry): String = when (entry) {
    is UiEntry.Message -> "m:${entry.id}"
    is UiEntry.Prose -> "p:${entry.id}"
    is UiEntry.Steps -> "s:${entry.steps.id}"
    is UiEntry.Plan -> "pl:${entry.v1.id}"
    is UiEntry.Questions -> "q:${entry.v1.id}"
    is UiEntry.Approval -> "a:${entry.v1.askId}"
    is UiEntry.Output -> "o:${entry.id}"
    is UiEntry.Note -> "n:${entry.id}"
    is UiEntry.Background -> "b:${entry.id}"
    is UiEntry.Notice -> "nt:${entry.id}"
    is UiEntry.Ended -> "e:${entry.id}"
    is UiEntry.Stopped -> "st:${entry.id}"
    is UiEntry.Compacted -> "c:${entry.id}"
    is UiEntry.Markdown -> "md:${entry.id}"
}

@Composable
fun NoticeRow(level: String, text: String, detail: String) {
    val colors = LocalHootColors.current
    val color = if (level == "error") colors.destructive else colors.amber
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        IconView("alert-circle", 14.dp, color)
        Text(
            text = text + detail,
            color = color,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun NoteRow(text: String) {
    val colors = LocalHootColors.current
    SelectionContainer {
        Text(text = text, color = colors.muted, fontSize = 13.sp, lineHeight = 19.sp)
    }
}

@Composable
private fun OutputRow(text: String) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(colors.codeBg)
            .border(Hairline, colors.border, RoundedCornerShape(8.dp))
            .padding(10.dp),
    ) {
        Box(modifier = Modifier.horizontalScroll(rememberScrollState())) {
            Column(modifier = Modifier.heightIn(max = 220.dp).verticalScroll(rememberScrollState())) {
                SelectionContainer {
                    Text(
                        text = text,
                        color = colors.muted,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun BackgroundRow(entry: UiEntry.Background, subagent: String) {
    val colors = LocalHootColors.current
    if (entry.text.isEmpty()) return
    val line = buildAnnotatedString {
        withStyle(SpanStyle(color = if (entry.failed) colors.destructive else colors.muted)) {
            append(entry.stateLabel)
        }
        append(" · ")
        if (entry.isAgent) append("$subagent ")
        if (entry.mono) {
            withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 12.5.sp)) {
                append(entry.text)
            }
        } else {
            append(entry.text)
        }
    }
    Text(
        text = line,
        color = colors.muted,
        fontSize = 13.sp,
        lineHeight = 19.sp,
        maxLines = 1,
    )
}

@Composable
private fun EndedRow(text: String) {
    val colors = LocalHootColors.current
    Row(
        modifier = Modifier.heightIn(min = 24.dp).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = text, color = colors.muted, fontSize = 12.5.sp)
    }
}

@Composable
private fun CompactedRow(blocks: List<MdBlock>?, label: String) {
    val colors = LocalHootColors.current
    var open by remember { mutableStateOf(false) }
    val divider = @Composable {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(modifier = Modifier.weight(1f).height(Hairline).background(colors.border))
            Text(label, color = colors.muted, fontSize = 12.sp)
            Box(modifier = Modifier.weight(1f).height(Hairline).background(colors.border))
        }
    }
    if (blocks == null) {
        divider()
        return
    }
    Column {
        Box(modifier = Modifier.clickable { open = !open }) { divider() }
        if (open) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(colors.card)
                    .border(Hairline, colors.border, RoundedCornerShape(10.dp))
                    .padding(10.dp),
            ) {
                Column(modifier = Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
                    MarkdownBlocks(blocks)
                }
            }
        }
    }
}

/** One entry of the conversation, as its kind shows it. */
@Composable
fun EntryView(
    vm: HootViewModel,
    computerId: String,
    sessionId: String,
    entry: UiEntry,
    compactedLabel: String,
) {
    val engine = vm.engine
    when (entry) {
        is UiEntry.Message -> MessageBubble(entry.text, entry.pictures, entry.sending)
        is UiEntry.Prose -> MarkdownBlocks(entry.blocks)
        is UiEntry.Steps -> StepsView(entry.steps, engine)
        is UiEntry.Plan -> PlanCard(vm, computerId, sessionId, entry.v1)
        is UiEntry.Questions -> QuestionsCard(vm, computerId, sessionId, entry.v1)
        is UiEntry.Approval -> ApprovalCard(vm, computerId, sessionId, entry.v1)
        is UiEntry.Output -> OutputRow(entry.text)
        is UiEntry.Note -> NoteRow(entry.text)
        is UiEntry.Background -> BackgroundRow(entry, engine.text("chatView.subagent"))
        is UiEntry.Notice -> NoticeRow(entry.level, entry.text, entry.detail)
        is UiEntry.Ended -> EndedRow(entry.text)
        is UiEntry.Stopped -> EndedRow(entry.text)
        is UiEntry.Compacted -> CompactedRow(entry.blocks, compactedLabel)
        is UiEntry.Markdown -> MarkdownBlocks(entry.blocks)
    }
}

@Composable
fun BeganNotices(notices: List<UiNotice>) {
    if (notices.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        notices.forEach { NoticeRow(it.level, it.text, it.detail) }
    }
}

@Suppress("unused")
private val unusedWeight = FontWeight.Normal

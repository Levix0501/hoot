package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.HootColors
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.UiCall
import dev.hootcode.mobile.uniffi.UiCallBody
import dev.hootcode.mobile.uniffi.UiCommandOutput
import dev.hootcode.mobile.uniffi.UiCommandOutputState
import dev.hootcode.mobile.uniffi.UiDiffKind
import dev.hootcode.mobile.uniffi.UiLineCount
import dev.hootcode.mobile.uniffi.UiOutputView
import dev.hootcode.mobile.uniffi.UiPart
import dev.hootcode.mobile.uniffi.UiStepDetail

private const val MONO_SIZE = 12.5f
private const val MONO_LINE = 18f

@Composable
private fun MonoText(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
    fontSize: Float = MONO_SIZE,
    lineHeight: Float = MONO_LINE,
    fontWeight: FontWeight? = null,
) {
    Text(
        text = text,
        color = color,
        fontFamily = FontFamily.Monospace,
        fontSize = fontSize.sp,
        lineHeight = lineHeight.sp,
        fontWeight = fontWeight,
        modifier = modifier,
    )
}

@Composable
private fun CodeCard(content: @Composable ColumnScope.() -> Unit) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(colors.codeBg)
            .border(Hairline, colors.border, RoundedCornerShape(8.dp)),
    ) {
        Box(modifier = Modifier.horizontalScroll(rememberScrollState())) {
            Column(
                modifier = Modifier
                    .heightIn(max = 280.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(8.dp),
                content = content,
            )
        }
    }
}

@Composable
private fun NothingText(text: String) {
    val colors = LocalHootColors.current
    Text(
        text = text,
        color = colors.muted,
        fontSize = 12.sp,
        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
    )
}

@Composable
private fun ExitBadge(exit: Long, engine: HootEngine) {
    val colors = LocalHootColors.current
    Text(
        text = engine.formatText("chatView.card.exitCode", listOf(exit.toString())),
        color = colors.destructive,
        fontSize = 11.sp,
        fontWeight = FontWeight.Medium,
    )
}

@Composable
fun LineCounts(lines: UiLineCount) {
    val colors = LocalHootColors.current
    if (lines.added + lines.removed == 0L) return
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        if (lines.added > 0) {
            Text("+${lines.added}", color = colors.emerald, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
        if (lines.removed > 0) {
            Text("-${lines.removed}", color = colors.destructive, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
    }
}

@Composable
private fun TodoList(items: List<dev.hootcode.mobile.uniffi.UiTodoItem>) {
    val colors = LocalHootColors.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        items.forEach { todo ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(modifier = Modifier.width(16.dp).padding(top = 2.dp), contentAlignment = Alignment.Center) {
                    when (todo.status) {
                        "done" -> IconView("circle-check", 14.dp, colors.emerald)
                        "now" -> Spinner(13.dp, colors.amber)
                        else -> Box(
                            modifier = Modifier
                                .padding(top = 4.dp)
                                .width(12.dp)
                                .height(12.dp)
                                .border(
                                    1.5.dp,
                                    if (todo.status == "dropped") colors.faint else colors.muted,
                                    CircleShape,
                                ),
                        )
                    }
                }
                Text(
                    text = todo.text,
                    color = if (todo.status == "dropped") colors.muted else colors.foreground,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                    textDecoration = if (todo.status == "dropped") TextDecoration.LineThrough else null,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun Pages(pages: List<dev.hootcode.mobile.uniffi.UiPage>, engine: HootEngine) {
    val colors = LocalHootColors.current
    val uriHandler = LocalUriHandler.current
    if (pages.isEmpty()) {
        NothingText(engine.text("chatView.card.noResults"))
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        pages.forEach { page ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        if (page.address.startsWith("http://") || page.address.startsWith("https://")) {
                            try {
                                uriHandler.openUri(page.address)
                            } catch (_: Exception) {
                            }
                        }
                    }
                    .padding(vertical = 2.dp),
            ) {
                val header = buildAnnotatedString {
                    withStyle(SpanStyle(color = colors.foreground, fontWeight = FontWeight.Medium, fontSize = 14.sp)) {
                        append(page.title)
                    }
                    append("  ")
                    withStyle(SpanStyle(color = colors.calloutNote, fontSize = 12.sp)) {
                        append(page.host)
                    }
                }
                Text(text = header, lineHeight = 20.sp)
                if (page.excerpt.isNotEmpty()) {
                    Text(
                        text = page.excerpt,
                        color = colors.muted,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
private fun PartView(part: UiPart, call: UiCall, index: Int, engine: HootEngine) {
    val colors = LocalHootColors.current
    when (part) {
        is UiPart.Command -> CommandBlock(part.purpose, part.text)
        is UiPart.Code -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            val color = when (part.tone) {
                "emerald" -> colors.emerald
                "destructive" -> colors.destructive
                else -> colors.muted
            }
            MonoText(part.name, color, fontWeight = FontWeight.Medium)
            CodeCard {
                SelectionContainer {
                    MonoText(part.text, colors.foreground)
                }
            }
        }
        is UiPart.Edit -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            MonoText(part.name, colors.muted, fontWeight = FontWeight.Medium)
            CodeCard {
                Column {
                    part.before.forEach { line ->
                        Box(modifier = Modifier.background(colors.diffRemovedBg).padding(horizontal = 2.dp)) {
                            MonoText("- $line", colors.foreground)
                        }
                    }
                    part.after.forEach { line ->
                        Box(modifier = Modifier.background(colors.diffAddedBg).padding(horizontal = 2.dp)) {
                            MonoText("+ $line", colors.foreground)
                        }
                    }
                }
            }
        }
        is UiPart.Patch -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (part.name != null) MonoText(part.name, colors.muted, fontWeight = FontWeight.Medium)
            CodeCard {
                Column {
                    part.lines.forEach { line ->
                        val background = when (line.kind) {
                            UiDiffKind.ADDED -> colors.diffAddedBg
                            UiDiffKind.REMOVED -> colors.diffRemovedBg
                            else -> Color.Transparent
                        }
                        val color = if (line.kind == UiDiffKind.HUNK) colors.muted else colors.foreground
                        Box(modifier = Modifier.background(background).padding(horizontal = 2.dp)) {
                            MonoText(line.text, color)
                        }
                    }
                }
            }
        }
        is UiPart.Input -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(engine.text("chatView.card.given"), color = colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                part.entries.forEach { entry ->
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        MonoText(entry.key, colors.muted, Modifier.width(90.dp), fontSize = 12f)
                        SelectionContainer(modifier = Modifier.weight(1f)) {
                            MonoText(entry.value, colors.foreground)
                        }
                    }
                }
            }
        }
        is UiPart.Output -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (part.label != null) {
                Text(part.label, color = colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
            when (val view = part.view) {
                is UiOutputView.Numbered -> CodeCard {
                    Column {
                        view.lines.forEach { line ->
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                MonoText(
                                    line.number,
                                    colors.faint,
                                    Modifier.width(28.dp),
                                    fontSize = 12f,
                                )
                                SelectionContainer { MonoText(line.text, colors.foreground) }
                            }
                        }
                    }
                }
                is UiOutputView.Markdown -> MarkdownBlocks(view.blocks)
                is UiOutputView.Text -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    val exit = view.exit
                    if (exit != null && exit != 0L) ExitBadge(exit, engine)
                    if (view.empty) {
                        NothingText(engine.text("chatView.card.noOutput"))
                    } else {
                        CodeCard {
                            SelectionContainer {
                                MonoText(view.text, if (view.failed) colors.destructive else colors.muted)
                            }
                        }
                    }
                }
            }
        }
        is UiPart.Prose -> Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (part.label != null) {
                Text(part.label, color = colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
            MarkdownBlocks(part.blocks, alpha = if (part.dim) 0.85f else 1f)
        }
        is UiPart.Todos -> Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)) {
            TodoList(part.items)
        }
        is UiPart.Pages -> Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)) {
            Pages(part.pages, engine)
        }
    }
}

@Composable
private fun CommandBlock(purpose: String?, text: String) {
    val colors = LocalHootColors.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.codeBg)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (purpose != null && purpose.isNotEmpty()) {
            Text(purpose, color = colors.muted, fontSize = 12.sp)
        }
        Row(modifier = Modifier.horizontalScroll(rememberScrollState())) {
            SelectionContainer {
                Row {
                    MonoText("$ ", colors.muted)
                    MonoText(text, colors.foreground)
                }
            }
        }
    }
}

@Composable
private fun CommandOutput(call: UiCall, output: UiCommandOutput, engine: HootEngine) {
    val colors = LocalHootColors.current
    Column(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(engine.text("chatView.card.output"), color = colors.muted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            val exitCode = output.exit
            if (exitCode != null && exitCode != 0L) ExitBadge(exitCode, engine)
        }
        when (output.state) {
            UiCommandOutputState.TEXT -> CodeCard {
                SelectionContainer {
                    MonoText(output.text, if (output.failed) colors.destructive else colors.muted)
                }
            }
            UiCommandOutputState.AWAITING, UiCommandOutputState.EMPTY -> {
                if (call.pictures == null) {
                    NothingText(
                        engine.text(
                            if (output.state == UiCommandOutputState.AWAITING) {
                                "chatView.card.awaitsOutput"
                            } else {
                                "chatView.card.noOutput"
                            },
                        ),
                    )
                }
            }
        }
    }
}

/** What there is to see of a call: a command over what it printed, or its parts one under the other. */
@Composable
fun ToolParts(call: UiCall, engine: HootEngine) {
    val colors = LocalHootColors.current
    when (val body = call.body) {
        is UiCallBody.Command -> Column {
            CommandBlock(body.purpose, body.text)
            Box(
                modifier = Modifier.fillMaxWidth().drawBehind {
                    drawLine(
                        colors.border,
                        androidx.compose.ui.geometry.Offset(0f, size.height),
                        androidx.compose.ui.geometry.Offset(size.width, size.height),
                        Hairline.toPx(),
                    )
                },
            ) {
                CommandOutput(call, body.output, engine)
            }
            body.others.forEachIndexed { index, part -> PartView(part, call, index, engine) }
        }
        is UiCallBody.Files -> Column {
            body.files.forEach { file ->
                val fileName = file.file
                val fileLines = file.lines
                Column(modifier = Modifier.fillMaxWidth()) {
                    if (fileName != null) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 10.dp, end = 10.dp, top = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            MonoText(fileName, colors.muted, fontWeight = FontWeight.Medium)
                            if (fileLines != null) LineCounts(fileLines)
                        }
                    }
                    file.parts.forEachIndexed { index, part ->
                        PartView(part, call, index, engine)
                    }
                }
            }
            body.allParts.forEachIndexed { index, part -> PartView(part, call, index, engine) }
        }
        is UiCallBody.Parts -> Column {
            body.parts.forEachIndexed { index, part -> PartView(part, call, index, engine) }
        }
    }
}

/** All there is to see of a call the user is to allow, one part under the other. */
@Composable
fun WholeParts(call: UiCall, engine: HootEngine) {
    val colors = LocalHootColors.current
    if (call.parts.isEmpty()) return
    Column {
        call.parts.forEachIndexed { index, part ->
            Box(
                modifier = if (index > 0) {
                    Modifier.fillMaxWidth().drawBehind {
                        drawLine(
                            colors.border,
                            androidx.compose.ui.geometry.Offset(0f, 0f),
                            androidx.compose.ui.geometry.Offset(size.width, 0f),
                            Hairline.toPx(),
                        )
                    }
                } else {
                    Modifier.fillMaxWidth()
                },
            ) {
                PartView(part, call, index, engine)
            }
        }
    }
}

/** What the agent thought, in a subtle muted card that scrolls on its own. */
@Composable
fun ThoughtText(blocks: List<dev.hootcode.mobile.uniffi.MdBlock>) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.codeBg)
            .border(Hairline, colors.border, RoundedCornerShape(10.dp))
            .padding(10.dp),
        contentAlignment = Alignment.TopStart,
    ) {
        Column(modifier = Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
            MarkdownBlocks(blocks, alpha = 0.9f)
        }
    }
}

/** The card of a single expanded step: what it thought, or what there is to see of its call. */
@Composable
fun StepPartsCard(detail: UiStepDetail, engine: HootEngine) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.card)
            .border(Hairline, colors.border, RoundedCornerShape(10.dp)),
    ) {
        when (detail) {
            is UiStepDetail.Thought -> Box(modifier = Modifier.padding(6.dp)) { ThoughtText(detail.blocks) }
            is UiStepDetail.Call -> ToolParts(detail.v1, engine)
        }
    }
}


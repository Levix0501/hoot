package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.HootColors
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.uniffi.CalloutKind
import dev.hootcode.mobile.uniffi.MdBlock
import dev.hootcode.mobile.uniffi.MdInline
import dev.hootcode.mobile.uniffi.TableAlign

private fun AnnotatedString.Builder.appendInlines(inlines: List<MdInline>, colors: HootColors) {
    for (inline in inlines) {
        when (inline) {
            is MdInline.Text -> append(inline.text)
            is MdInline.Strong -> {
                pushStyle(SpanStyle(fontWeight = FontWeight.SemiBold))
                appendInlines(inline.children, colors)
                pop()
            }
            is MdInline.Emphasis -> {
                pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                appendInlines(inline.children, colors)
                pop()
            }
            is MdInline.Strikethrough -> {
                pushStyle(SpanStyle(textDecoration = TextDecoration.LineThrough))
                appendInlines(inline.children, colors)
                pop()
            }
            is MdInline.Code -> withStyle(
                SpanStyle(
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp,
                    background = colors.codeBg,
                    color = colors.foreground,
                ),
            ) {
                append(inline.text)
            }
            is MdInline.Link -> withLink(
                LinkAnnotation.Url(
                    inline.href,
                    TextLinkStyles(
                        style = SpanStyle(
                            color = colors.calloutNote,
                            textDecoration = TextDecoration.Underline,
                        ),
                    ),
                ),
            ) {
                appendInlines(inline.children, colors)
            }
            is MdInline.Image -> withLink(
                LinkAnnotation.Url(
                    inline.href,
                    TextLinkStyles(
                        style = SpanStyle(
                            color = colors.calloutNote,
                            textDecoration = TextDecoration.Underline,
                        ),
                    ),
                ),
            ) {
                append(inline.alt.ifEmpty { inline.href })
            }
            MdInline.LineBreak -> append('\n')
        }
    }
}

private fun inlineString(inlines: List<MdInline>, colors: HootColors): AnnotatedString =
    buildAnnotatedString { appendInlines(inlines, colors) }

@Composable
private fun Checkbox(checked: Boolean, colors: HootColors) {
    Box(
        modifier = Modifier
            .width(14.dp)
            .height(14.dp)
            .clip(RoundedCornerShape(3.dp))
            .background(if (checked) colors.emerald else Color.Transparent)
            .border(1.5.dp, if (checked) colors.emerald else colors.muted, RoundedCornerShape(3.dp)),
        contentAlignment = Alignment.Center,
    ) {
        if (checked) {
            Text("✓", fontSize = 10.sp, fontWeight = FontWeight.Bold, lineHeight = 12.sp, color = colors.background)
        }
    }
}

@Composable
private fun TableCell(text: AnnotatedString, header: Boolean, index: Int, align: TableAlign?, colors: HootColors) {
    val textAlign = when (align) {
        TableAlign.CENTER -> TextAlign.Center
        TableAlign.RIGHT -> TextAlign.End
        else -> TextAlign.Start
    }
    Box(modifier = Modifier.widthIn(min = 90.dp, max = 320.dp)) {
        Row(modifier = Modifier.fillMaxWidth()) {
            if (index > 0) {
                Box(
                    modifier = Modifier
                        .width(Hairline)
                        .fillMaxHeight()
                        .background(colors.border),
                )
            }
            Text(
                text = text,
                color = colors.foreground,
                fontSize = 15.sp,
                lineHeight = 22.sp,
                fontWeight = if (header) FontWeight.SemiBold else FontWeight.Normal,
                textAlign = textAlign,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp).weight(1f),
            )
        }
    }
}

@Composable
private fun BlockView(block: MdBlock, colors: HootColors) {
    when (block) {
        is MdBlock.Heading -> {
            val sizes = listOf(20, 18, 16, 15, 14, 14)
            val size = sizes[(block.level.toInt() - 1).coerceIn(0, 5)]
            Text(
                text = inlineString(block.inlines, colors),
                color = colors.foreground,
                fontSize = size.sp,
                lineHeight = (size * 1.35f).sp,
                fontWeight = FontWeight.Bold,
            )
        }
        is MdBlock.Paragraph -> Text(
            text = inlineString(block.inlines, colors),
            color = colors.foreground,
            fontSize = 15.sp,
            lineHeight = 22.sp,
        )
        is MdBlock.CodeBlock -> Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(colors.codeBg)
                .border(Hairline, colors.border, RoundedCornerShape(10.dp))
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (block.language.isNotEmpty()) {
                Text(
                    text = block.language.uppercase(),
                    color = colors.muted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
            Row(modifier = Modifier.horizontalScroll(rememberScrollState())) {
                Text(
                    text = block.text,
                    color = colors.foreground,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp,
                    lineHeight = 19.sp,
                )
            }
        }
        is MdBlock.Blockquote -> Row(modifier = Modifier.height(IntrinsicSize.Min)) {
            Box(
                modifier = Modifier
                    .width(2.dp)
                    .fillMaxHeight()
                    .background(colors.border),
            )
            Column(
                modifier = Modifier.padding(start = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                block.blocks.forEach { BlockView(it, colors) }
            }
        }
        is MdBlock.Callout -> {
            val color = when (block.kind) {
                CalloutKind.NOTE -> colors.calloutNote
                CalloutKind.TIP -> colors.calloutTip
                CalloutKind.IMPORTANT -> colors.calloutImportant
                CalloutKind.WARNING -> colors.calloutWarning
                CalloutKind.CAUTION -> colors.calloutCaution
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(colors.codeBg)
                    .height(IntrinsicSize.Min),
            ) {
                Box(
                    modifier = Modifier
                        .width(3.dp)
                        .fillMaxHeight()
                        .background(color),
                )
                Column(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = block.label,
                        color = color,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    block.blocks.forEach { BlockView(it, colors) }
                }
            }
        }
        is MdBlock.ListBlock -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            block.items.forEachIndexed { index, item ->
                val marker = if (block.ordered) "${block.start.toLong() + index}." else "•"
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .widthIn(min = if (block.ordered) 22.dp else 14.dp)
                            .padding(top = 2.dp),
                    ) {
                        val taskChecked = item.taskChecked
                        if (taskChecked != null) {
                            Checkbox(checked = taskChecked, colors = colors)
                        } else {
                            Text(text = marker, color = colors.muted, fontSize = 15.sp, lineHeight = 22.sp)
                        }
                    }
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        item.blocks.forEach { BlockView(it, colors) }
                    }
                }
            }
        }
        is MdBlock.Table -> Row(modifier = Modifier.horizontalScroll(rememberScrollState())) {
            Column(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .border(Hairline, colors.border, RoundedCornerShape(8.dp)),
            ) {
                Row(modifier = Modifier.background(colors.codeBg)) {
                    block.headers.forEachIndexed { index, cell ->
                        TableCell(inlineString(cell, colors), true, index, block.alignments.getOrNull(index), colors)
                    }
                }
                block.rows.forEach { row ->
                    Row(
                        modifier = Modifier.drawBehind {
                            drawLine(
                                colors.border,
                                Offset(0f, 0f),
                                Offset(size.width, 0f),
                                Hairline.toPx(),
                            )
                        },
                    ) {
                        row.forEachIndexed { index, cell ->
                            TableCell(inlineString(cell, colors), false, index, block.alignments.getOrNull(index), colors)
                        }
                    }
                }
            }
        }
        MdBlock.ThematicBreak -> Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .height(Hairline)
                .background(colors.border),
        )
        is MdBlock.Html -> Text(
            text = block.text,
            color = colors.muted,
            fontSize = 15.sp,
            lineHeight = 22.sp,
        )
    }
}

/** Native Markdown rendered from the Rust core's parsed blocks. */
@Composable
fun MarkdownBlocks(blocks: List<MdBlock>, modifier: Modifier = Modifier, alpha: Float = 1f) {
    val colors = LocalHootColors.current
    SelectionContainer(modifier = modifier.alpha(alpha)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            blocks.forEach { BlockView(it, colors) }
        }
    }
}

/** A single line of inline Markdown, with the text styles the blocks use. */
@Composable
fun InlineText(text: String, color: Color, style: TextStyle, modifier: Modifier = Modifier) {
    Text(text = text, color = color, style = style, modifier = modifier)
}

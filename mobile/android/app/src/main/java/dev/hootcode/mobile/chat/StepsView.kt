package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.theme.rememberElapsed
import dev.hootcode.mobile.ui.rowClick
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.UiLineCount
import dev.hootcode.mobile.uniffi.UiStepRow
import dev.hootcode.mobile.uniffi.UiSteps

@Composable
private fun ChangesInline(lines: UiLineCount) {
    val colors = LocalHootColors.current
    if (lines.added + lines.removed == 0L) return
    Row {
        if (lines.added > 0) {
            Text("+${lines.added}", color = colors.emerald, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
        if (lines.added > 0 && lines.removed > 0) {
            Text(" ", fontSize = 12.sp)
        }
        if (lines.removed > 0) {
            Text("-${lines.removed}", color = colors.destructive, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
    }
}

@Composable
private fun StepRow(row: UiStepRow, engine: HootEngine) {
    val colors = LocalHootColors.current
    var open by remember(row.id) { mutableStateOf(false) }
    val runs = row.status == "running" && row.timeSince != null
    val goesOn = row.status == "running"
    val elapsed = rememberElapsed(row.timeMs, row.timeSince, inTenths = true)
    val timeText = if (elapsed >= (if (goesOn) 100.0 else 1.0)) engine.stepTimeText(elapsed, goesOn) else null
    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .then(if (row.hasMore) Modifier.rowClick({ open = !open }, colors.accent) else Modifier)
                .padding(vertical = 5.dp, horizontal = 0.dp)
                .padding(end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(modifier = Modifier.width(18.dp), contentAlignment = Alignment.Center) {
                if (runs) Spinner(13.dp, colors.muted) else IconView(row.icon, 14.dp, colors.muted)
            }
            Text(
                text = row.text,
                color = colors.foreground,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            row.lines?.let { ChangesInline(it) }
            val failedLabel = row.failedLabel
            if (failedLabel != null) {
                Text(failedLabel, color = colors.destructive, fontSize = 11.sp, fontWeight = FontWeight.Medium)
            } else if (timeText != null) {
                Text(timeText, color = colors.muted, fontSize = 12.sp)
            }
            if (row.hasMore) {
                IconView(if (open) "chevron-up" else "chevron-down", 13.dp, colors.muted)
            }
        }
        if (open) {
            Box(modifier = Modifier.padding(bottom = 8.dp)) {
                StepPartsCard(row.detail, engine)
            }
        }
    }
}

/**
 * The steps an agent took one after the other, on one line: what it is at
 * while it goes on, then all it did. A tap opens them, each on a line of its
 * own, or what there is to see of a single one.
 */
@Composable
fun StepsView(steps: UiSteps, engine: HootEngine) {
    val colors = LocalHootColors.current
    var open by remember(steps.id) { mutableStateOf(false) }
    val summary = steps.summary
    val goesOn = summary.goesOn
    val only = steps.only
    val opens = only == null || only.hasMore
    val elapsed = rememberElapsed(summary.timeMs, summary.timeSince, inTenths = true)
    val timeText = if (elapsed >= (if (goesOn) 100.0 else 1.0)) engine.stepTimeText(elapsed, goesOn) else ""

    val line = buildAnnotatedString {
        summary.purposePrefix?.let { purpose ->
            withStyle(androidx.compose.ui.text.SpanStyle(color = colors.muted)) {
                append(purpose)
                append(" · ")
            }
        }
        if (summary.summary != null) {
            append(summary.summary)
        } else {
            summary.deeds.forEachIndexed { index, deed ->
                if (index > 0) append(" · ")
                append(deed.text)
                if (deed.added > 0) {
                    withStyle(androidx.compose.ui.text.SpanStyle(color = colors.emerald)) { append(" +${deed.added}") }
                }
                if (deed.removed > 0) {
                    withStyle(androidx.compose.ui.text.SpanStyle(color = colors.destructive)) { append(" -${deed.removed}") }
                }
            }
        }
        val onlyLines = summary.onlyLines
        if (only != null && onlyLines != null) {
            if (onlyLines.added > 0) {
                withStyle(androidx.compose.ui.text.SpanStyle(color = colors.emerald)) { append(" +${onlyLines.added}") }
            }
            if (onlyLines.removed > 0) {
                withStyle(androidx.compose.ui.text.SpanStyle(color = colors.destructive)) { append(" -${onlyLines.removed}") }
            }
        }
        if (goesOn && summary.doneCount > 0 && only == null) {
            withStyle(androidx.compose.ui.text.SpanStyle(color = colors.muted)) {
                append(" · ")
                append(summary.labelDone ?: "")
            }
        }
        if (summary.failedCount > 0) {
            withStyle(androidx.compose.ui.text.SpanStyle(color = colors.destructive)) {
                append(" · ")
                append(if (only == null) summary.labelFailures ?: "" else summary.labelFailed ?: "")
            }
        }
        if ((only == null || summary.failedCount == 0L) && timeText.isNotEmpty()) {
            withStyle(androidx.compose.ui.text.SpanStyle(color = colors.muted)) {
                append(" · ")
                append(timeText)
            }
        }
    }

    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .then(if (opens) Modifier.rowClick({ open = !open }, colors.accent) else Modifier)
                .padding(start = 2.dp, end = 4.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(modifier = Modifier.padding(top = 2.dp).graphicsLayer { rotationZ = if (open) 90f else 0f }) {
                IconView("chevron-right", 15.dp, colors.muted)
            }
            Row(
                modifier = Modifier.padding(top = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                summary.icons.forEach { IconView(it, 14.dp, colors.muted) }
            }
            Text(
                text = line,
                color = colors.foreground,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                lineHeight = 20.sp,
                maxLines = if (open && only != null) Int.MAX_VALUE else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }
        if (open) {
            Column(
                modifier = Modifier.padding(start = 8.dp, end = 2.dp, bottom = 4.dp, top = 0.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (only != null) {
                    StepPartsCard(only.detail, engine)
                } else {
                    Box(modifier = Modifier.padding(start = 5.dp).fillMaxWidth()) {
                        Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .fillMaxHeight()
                                    .background(colors.border),
                            )
                            Column(modifier = Modifier.padding(start = 8.dp).weight(1f)) {
                                steps.rows.forEach { row -> StepRow(row, engine) }
                            }
                        }
                    }
                    if (steps.showCollapse) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { open = false }
                                .padding(vertical = 6.dp, horizontal = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            IconView("chevron-up", 14.dp, colors.muted)
                            Text(
                                engine.text("chatView.collapse"),
                                color = colors.muted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Suppress("unused")
private fun unusedString(): AnnotatedString = AnnotatedString("")

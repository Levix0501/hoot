package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.ui.ChoiceDialog
import dev.hootcode.mobile.ui.rowClick
import dev.hootcode.mobile.uniffi.UiComposer
import dev.hootcode.mobile.uniffi.UiMode
import dev.hootcode.mobile.uniffi.UiWaitingMessage
import kotlinx.coroutines.launch

@Composable
private fun Notices(list: List<dev.hootcode.mobile.uniffi.UiNotice>) {
    val colors = LocalHootColors.current
    if (list.isEmpty()) return
    Column(
        modifier = Modifier.fillMaxWidth().padding(start = 2.dp, end = 2.dp, bottom = 6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        list.forEach { notice ->
            val color = if (notice.level == "error") colors.destructive else colors.amber
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                IconView("alert-circle", 14.dp, color)
                Text(
                    text = notice.text + notice.detail,
                    color = color,
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun WaitingMessages(
    waiting: List<UiWaitingMessage>,
    expanded: Boolean,
    onToggle: () -> Unit,
    onRetract: (String, Boolean) -> Unit,
) {
    val colors = LocalHootColors.current
    if (waiting.isEmpty()) return
    val first = waiting.first()
    val more = waiting.size - 1
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(colors.field)
            .border(Hairline, colors.border, RoundedCornerShape(12.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(36.dp)
                .clickable(onClick = onToggle)
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = first.shownText,
                color = colors.foreground,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (more > 0) {
                Text("+$more", color = colors.muted, fontSize = 12.sp)
            }
            IconView(if (expanded) "chevron-down" else "chevron-up", 14.dp, colors.muted)
        }
        if (expanded) {
            Column(modifier = Modifier.heightIn(max = 200.dp).verticalScroll(rememberScrollState())) {
                waiting.forEachIndexed { index, message ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("${index + 1}", color = colors.muted, fontSize = 12.sp, modifier = Modifier.width(14.dp))
                        Text(
                            text = message.shownText.ifEmpty { message.text },
                            color = colors.foreground,
                            fontSize = 13.sp,
                            lineHeight = 18.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        if (message.canGo) {
                            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { onRetract(message.text, true) }
                                        .padding(4.dp),
                                ) {
                                    IconView("pencil", 14.dp, colors.muted)
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { onRetract(message.text, false) }
                                        .padding(4.dp),
                                ) {
                                    IconView("x", 14.dp, colors.muted)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CommandsPopup(
    composer: UiComposer,
    onPick: (String) -> Unit,
) {
    val colors = LocalHootColors.current
    if (composer.commands.isEmpty()) return
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(colors.card)
            .border(Hairline, colors.border, RoundedCornerShape(12.dp)),
    ) {
        Column(modifier = Modifier.heightIn(max = 180.dp).verticalScroll(rememberScrollState())) {
            composer.commands.forEach { command ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(36.dp)
                        .rowClick({ onPick(command.name) }, colors.accent)
                        .padding(horizontal = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("/${command.name}", color = colors.foreground, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    Text(
                        text = command.description,
                        color = colors.muted,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

/** The composer dock: notices, queued messages, slash commands, the input, and its controls. */
@Composable
fun Composer(
    vm: HootViewModel,
    computerId: String,
    sessionId: String,
    composer: UiComposer,
) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    var expandedWaiting by remember(sessionId) { mutableStateOf(false) }
    var draft by remember(sessionId) { mutableStateOf(composer.draft) }
    var modeDialog by remember { mutableStateOf(false) }
    val fetched = remember(sessionId) { booleanArrayOf(false) }

    LaunchedEffect(composer.draft) {
        if (composer.draft != draft) draft = composer.draft
    }
    LaunchedEffect(composer.commandPrefix) {
        if (composer.commandPrefix != null && !fetched[0]) {
            fetched[0] = true
            engine.listCommands(computerId, sessionId)
        }
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        Notices(composer.notices)
        WaitingMessages(
            waiting = composer.waiting,
            expanded = expandedWaiting,
            onToggle = { expandedWaiting = !expandedWaiting },
            onRetract = { text, toDraft ->
                scope.launch { engine.retractMessage(computerId, sessionId, text, toDraft) }
            },
        )
        CommandsPopup(composer) { name ->
            draft = "/$name "
            engine.setDraft(computerId, sessionId, "/$name ")
        }
        val empty = draft.trim().isEmpty()
        val works = composer.canStop
        val stops = works && empty
        val enabled = stops || (!empty && composer.connected)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(colors.field)
                .border(Hairline, colors.border, RoundedCornerShape(20.dp))
                .padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 6.dp),
        ) {
            BasicTextField(
                value = draft,
                onValueChange = { text ->
                    draft = text
                    engine.setDraft(computerId, sessionId, text)
                },
                textStyle = TextStyle(color = colors.foreground, fontSize = 15.sp, lineHeight = 22.sp),
                cursorBrush = SolidColor(colors.foreground),
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                    capitalization = KeyboardCapitalization.Sentences,
                ),
                modifier = Modifier.fillMaxWidth().heightIn(min = 22.dp, max = 120.dp),
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.TopStart) {
                        if (draft.isEmpty()) {
                            Text(engine.text("chatView.message"), color = colors.muted, fontSize = 15.sp)
                        }
                        inner()
                    }
                },
            )
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).heightIn(min = 34.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                val activeMode: UiMode? = composer.mode
                if (composer.modes.isNotEmpty() && activeMode != null) {
                    Row(
                        modifier = Modifier
                            .height(30.dp)
                            .clip(RoundedCornerShape(15.dp))
                            .rowClick({ modeDialog = true }, colors.accent)
                            .padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        IconView(activeMode.icon, 14.dp, colors.muted)
                        Text(
                            text = activeMode.name,
                            color = colors.muted,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.widthIn(max = 180.dp),
                        )
                        IconView("chevron-down", 12.dp, colors.muted)
                    }
                }
                Spacer(modifier = Modifier.weight(1f))
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(colors.primary)
                        .alpha(if (!stops && (empty || !composer.connected)) 0.35f else 1f)
                        .clickable(enabled = enabled) {
                            if (stops) {
                                scope.launch { engine.stopTurn(computerId, sessionId) }
                            } else {
                                val text = draft
                                draft = ""
                                scope.launch {
                                    if (!engine.sendMessage(computerId, sessionId, text)) {
                                        // The engine restores the draft if it was refused.
                                    }
                                }
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    if (stops) {
                        Box(
                            modifier = Modifier
                                .size(11.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(colors.primaryForeground),
                        )
                    } else {
                        IconView("arrow-up", 17.dp, colors.primaryForeground)
                    }
                }
            }
        }
    }
    if (modeDialog) {
        val modes = composer.modes
        val active = composer.mode
        ChoiceDialog(
            options = modes.map { if (it.id == active?.id) "${it.name} ✓" else it.name },
            onPick = { index ->
                val mode = modes.getOrNull(index)
                if (mode != null) {
                    scope.launch { engine.changeMode(computerId, sessionId, mode.id) }
                }
            },
            onDismiss = { modeDialog = false },
        )
    }
}

@Suppress("unused")
private val invisible = Color.Transparent

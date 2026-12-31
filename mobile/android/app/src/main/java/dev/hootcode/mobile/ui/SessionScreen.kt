package dev.hootcode.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.chat.ChatView
import dev.hootcode.mobile.theme.AgentMark
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.StateLight
import dev.hootcode.mobile.uniffi.SessionHeaderSnapshot
import dev.hootcode.mobile.uniffi.UiSessionTab
import kotlinx.coroutines.launch
import kotlin.math.max

@Composable
private fun SessionTabView(
    tab: UiSessionTab,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = LocalHootColors.current
    val closed = tab.state == null
    Row(
        modifier = modifier
            .height(32.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (tab.active) colors.accent else androidx.compose.ui.graphics.Color.Transparent)
            .clickable(onClick = onPress)
            .padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        AgentMark(tab.toolId, 14.dp, dim = closed)
        Text(
            text = tab.name,
            color = if (closed) colors.faint else if (tab.active) colors.foreground else colors.muted,
            fontSize = 13.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.widthIn(max = 220.dp),
        )
        val state = tab.state
        if (state != null) {
            StateLight(state)
        }
    }
}

@Composable
private fun HeaderBranch(branch: String) {
    val colors = LocalHootColors.current
    if (branch.isEmpty()) return
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        modifier = Modifier.padding(start = 6.dp),
    ) {
        IconView("git-branch", 12.dp, colors.muted)
        Text(
            text = branch,
            color = colors.muted,
            fontSize = 13.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
    }
}

@Composable
private fun EndedBar(
    header: SessionHeaderSnapshot,
    resumeLabel: String,
    closeLabel: String,
    onResume: () -> Unit,
    onClose: () -> Unit,
) {
    val colors = LocalHootColors.current
    val ended = header.ended ?: return
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .drawBehind {
                drawLine(colors.border, Offset(0f, 0f), Offset(size.width, 0f), Hairline.toPx())
            }
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = ended.text,
            color = if (ended.abnormal) colors.destructive else colors.muted,
            fontSize = 14.sp,
            modifier = Modifier.weight(1f),
        )
        if (ended.connected) {
            Box(
                modifier = Modifier
                    .height(32.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .border(Hairline, colors.border, RoundedCornerShape(8.dp))
                    .rowClick({ if (ended.resumable) onResume() else onClose() }, colors.accent)
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (ended.resumable) resumeLabel else closeLabel,
                    color = colors.foreground,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }
}

/**
 * A session as a chat: the tabs of the sessions of its folder over it, whose
 * name and branch the header shows, and its conversation with the box its
 * messages are written in.
 */
@Composable
fun SessionScreen(
    vm: HootViewModel,
    computerId: String,
    sessionId: String,
    onBack: () -> Unit,
    onReplaceSession: (String) -> Unit,
    onNewSession: (String, String, String?) -> Unit,
) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val tick by vm.tick.collectAsState()
    val header = remember(tick, computerId, sessionId) { engine.sessionHeaderSnapshot(computerId, sessionId) }

    var siblings by remember(computerId) { mutableStateOf<List<String>>(emptyList()) }
    var hadHeader by remember(sessionId) { mutableStateOf(false) }
    var resuming by remember(computerId) { mutableStateOf(false) }
    var confirmClose by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    var tabFailure by remember { mutableStateOf<String?>(null) }
    var tabErrorTitle by remember { mutableStateOf("") }

    val nextTab by vm.nextTab.collectAsState()
    LaunchedEffect(nextTab) {
        val target = nextTab
        if (target != null) {
            vm.clearNextTab()
            onReplaceSession(target)
        }
    }

    LaunchedEffect(header) {
        if (header != null) {
            hadHeader = true
            if (header.hasPlace) {
                siblings = header.siblings
            }
        } else if (hadHeader && !resuming) {
            val ids = siblings
            val index = ids.indexOf(sessionId)
            val next = if (index == -1) null else ids.getOrNull(index + 1) ?: ids.getOrNull(index - 1)
            if (next != null && engine.sessionHeaderSnapshot(computerId, next) != null) {
                onReplaceSession(next)
            } else {
                onBack()
            }
        }
    }

    val closeSession = {
        if (header?.connected == true) {
            scope.launch { engine.closeSession(computerId, sessionId) }
        }
    }

    val resume = {
        if (!resuming) {
            resuming = true
            scope.launch {
                val outcome = engine.resumeSession(computerId, sessionId)
                if (outcome.sessionId != null) {
                    onReplaceSession(outcome.sessionId!!)
                    resuming = false
                } else {
                    resuming = false
                    failure = outcome.message
                    if (engine.sessionHeaderSnapshot(computerId, sessionId) == null) {
                        onBack()
                    }
                }
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
    ) {
        if (header != null) {
            HootHeader(
                title = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(end = 8.dp),
                    ) {
                        Text(
                            text = header.titleName,
                            color = colors.foreground,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (header.hasPlace) {
                            HeaderBranch(header.branch)
                        }
                    }
                },
                onBack = onBack,
                trailing = {
                    IconButtonView(
                        icon = "x",
                        size = 22,
                        color = colors.foreground,
                        enabled = header.connected,
                        onClick = {
                            if (header.ended != null) closeSession() else confirmClose = true
                        },
                    )
                },
            )
            if (header.hasPlace) {
                val scrollState = rememberScrollState()
                val tabSpans = remember(sessionId) { mutableMapOf<String, Pair<Float, Float>>() }
                var viewport by remember { mutableStateOf(0) }
                fun reveal(id: String) {
                    val span = tabSpans[id] ?: return
                    val seen = scrollState.value.toFloat()
                    val width = viewport.toFloat()
                    if (width <= 0f) return
                    if (span.first < seen + 8f) {
                        scope.launch { scrollState.scrollTo(max(0, (span.first - 8f).toInt())) }
                    } else if (span.first + span.second > seen + width - 8f) {
                        scope.launch {
                            scrollState.scrollTo((span.first + span.second - width + 8f).toInt())
                        }
                    }
                }
                LaunchedEffect(sessionId, header.openTabs) { reveal(sessionId) }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .onSizeChanged { viewport = it.width }
                        .drawBehind {
                            drawLine(
                                colors.border,
                                Offset(0f, size.height),
                                Offset(size.width, size.height),
                                Hairline.toPx(),
                            )
                        },
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(scrollState)
                            .padding(horizontal = 8.dp)
                            .height(44.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        header.openTabs.forEach { tab ->
                            SessionTabView(
                                tab = tab,
                                onPress = { onReplaceSession(tab.id) },
                                modifier = Modifier.onGloballyPositioned { coordinates ->
                                    tabSpans[tab.id] = coordinates.positionInParent().x to coordinates.size.width.toFloat()
                                    if (tab.id == sessionId) reveal(sessionId)
                                },
                            )
                        }
                        if (header.canAddTab) {
                            Box(
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(RoundedCornerShape(16.dp))
                                    .clickable {
                                        val root = header.placeRoot
                                        if (root != null) {
                                            onNewSession(computerId, root, header.worktreePath)
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                IconView("plus", 16.dp, colors.muted)
                            }
                        }
                        header.closedTabs.forEach { tab ->
                            val closed = tab.copy(state = null, active = false)
                            SessionTabView(
                                tab = closed,
                                onPress = {
                                    if (header.connected) {
                                        scope.launch {
                                            val outcome = engine.openSaved(computerId, tab.id)
                                            if (outcome.sessionId != null) {
                                                onReplaceSession(outcome.sessionId!!)
                                            } else {
                                                tabErrorTitle = engine.text("sessions.couldNotOpen")
                                                tabFailure = outcome.message
                                            }
                                        }
                                    }
                                },
                            )
                        }
                    }
                }
            }
            ChatView(
                vm = vm,
                computerId = computerId,
                sessionId = sessionId,
                ended = header.ended != null,
            )
            if (header.ended != null) {
                EndedBar(
                    header = header,
                    resumeLabel = engine.text("sessions.resume"),
                    closeLabel = engine.text("common.close"),
                    onResume = resume,
                    onClose = closeSession,
                )
            }
        }
    }

    if (confirmClose && header != null) {
        ConfirmDialog(
            title = header.sessionName,
            confirmLabel = engine.text("common.close"),
            dismissLabel = engine.text("common.cancel"),
            destructive = true,
            onConfirm = { closeSession() },
            onDismiss = { confirmClose = false },
        )
    }
    failure?.let { message ->
        MessageDialog(
            title = engine.text("sessions.couldNotOpen"),
            message = message,
            onDismiss = { failure = null },
        )
    }
    tabFailure?.let { message ->
        MessageDialog(
            title = tabErrorTitle.ifEmpty { engine.text("sessions.couldNotOpen") },
            message = message,
            onDismiss = { tabFailure = null },
        )
    }
}

@Suppress("unused")
private fun unusedEndedLabel() = Unit

package dev.hootcode.mobile.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.AgentMark
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.uniffi.UiEntry
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
private fun CenteredNotice(text: String) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier.fillMaxSize().padding(horizontal = 32.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, color = colors.muted, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun CenteredSpinner() {
    val colors = LocalHootColors.current
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Spinner(18.dp, colors.muted)
    }
}

/** A session's chat view: its conversation, its messages box, and where it shows the conversation. */
@Composable
fun ChatView(vm: HootViewModel, computerId: String, sessionId: String, ended: Boolean) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val tick by vm.tick.collectAsState()
    val snap = remember(tick, computerId, sessionId) { engine.chatSnapshot(computerId, sessionId) }

    DisposableEffect(computerId, sessionId) {
        engine.openChat(computerId, sessionId)
        onDispose { engine.closeChat(computerId, sessionId) }
    }

    if (snap == null) {
        Box(modifier = Modifier.fillMaxSize())
        return
    }

    val toolNull = snap.tool == null
    val slowCondition = toolNull && snap.supported && !snap.sessionExited
    var slowHeld by remember(sessionId) { mutableStateOf(false) }
    LaunchedEffect(slowCondition, sessionId) {
        if (!slowCondition) {
            slowHeld = false
        } else {
            delay(4_000)
            slowHeld = true
        }
    }
    val slow = slowCondition && slowHeld

    val waitsCondition = snap.waitsElsewhere
    var waitsHeld by remember(sessionId) { mutableStateOf(false) }
    LaunchedEffect(waitsCondition, sessionId) {
        if (!waitsCondition) {
            waitsHeld = false
        } else {
            delay(1_000)
            waitsHeld = true
        }
    }
    val waitsElsewhere = waitsCondition && waitsHeld

    if (snap.chatSupported == false) {
        CenteredNotice(engine.formatText("phone.updateHootOn", listOf(snap.computerName)))
        return
    }
    if (toolNull) {
        if (!snap.supported || snap.sessionExited || slow) {
            CenteredNotice(engine.formatText("phone.chatUnavailable", listOf(snap.computerName)))
        } else {
            CenteredSpinner()
        }
        return
    }

    val scroll = rememberScrollState()
    var atBottom by remember(sessionId) { mutableStateOf(true) }
    val density = LocalDensity.current
    val thresholdPx = with(density) { 48.dp.toPx() }
    val sendingCount = snap.entries.count { it is UiEntry.Message && it.sending }
    var sentBefore by remember(sessionId) { mutableStateOf(0) }

    LaunchedEffect(scroll, sessionId) {
        snapshotFlow { scroll.value }.collect {
            if (scroll.isScrollInProgress) {
                atBottom = scroll.maxValue - scroll.value < thresholdPx
            }
        }
    }
    LaunchedEffect(sendingCount) {
        if (sendingCount > sentBefore) {
            atBottom = true
            scroll.scrollTo(scroll.maxValue)
        }
        sentBefore = sendingCount
    }
    LaunchedEffect(snap.entries, snap.activity, scroll.maxValue) {
        if (snap.hasRows || snap.entries.isNotEmpty()) {
            if (atBottom) {
                withFrameNanos { }
                scroll.scrollTo(scroll.maxValue)
                delay(80)
                if (atBottom) scroll.scrollTo(scroll.maxValue)
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(scroll)
                    .padding(horizontal = 12.dp)
                    .padding(top = 8.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (snap.hasEarlier) {
                    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Text(
                            text = engine.text("chatView.showEarlier"),
                            color = colors.muted,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    atBottom = false
                                    engine.loadEarlier(computerId, sessionId)
                                }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }
                if (snap.hasRows && !snap.earlier && snap.began.isNotEmpty()) {
                    BeganNotices(snap.began)
                }
                val compactedLabel = engine.text("chatView.compacted")
                snap.entries.forEach { entry ->
                    key(entryKey(entry)) {
                        EntryView(vm, computerId, sessionId, entry, compactedLabel)
                    }
                }
                ActivityRow(snap.activity, engine)
            }
            if (!atBottom && !ended) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 12.dp),
                ) {
                    Row(
                        modifier = Modifier
                            .shadow(2.dp, RoundedCornerShape(17.dp))
                            .clip(RoundedCornerShape(17.dp))
                            .background(colors.card)
                            .border(Hairline, colors.border, RoundedCornerShape(17.dp))
                            .clickable {
                                atBottom = true
                                scope.launch { scroll.scrollTo(scroll.maxValue) }
                            }
                            .height(34.dp)
                            .padding(horizontal = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        snap.awaitsText?.let { label ->
                            Text(
                                text = label,
                                color = colors.foreground,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        IconView("arrow-down", 15.dp, colors.foreground)
                    }
                }
            }
        }
        if (!ended) {
            if (waitsElsewhere) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 1.dp)
                        .background(colors.background),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        AgentMark(snap.tool ?: "shell", 16.dp)
                        Text(
                            text = snap.waitsText ?: "",
                            color = colors.muted,
                            fontSize = 14.sp,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            } else {
                snap.composer?.let { composer ->
                    Box(modifier = Modifier.padding(horizontal = 12.dp).padding(top = 6.dp, bottom = 8.dp)) {
                        Composer(vm, computerId, sessionId, composer)
                    }
                }
            }
        }
    }
}

package dev.hootcode.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.AgentMark
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.uniffi.ActionResultUi
import kotlinx.coroutines.launch

/**
 * Starts a session of one of the computer's coding agents in a project's own
 * folder or one of its worktrees, its default agent first.
 */
@Composable
fun NewSessionSheet(
    vm: HootViewModel,
    computerId: String,
    root: String,
    worktreePath: String?,
    fromTabs: Boolean,
    onClose: () -> Unit,
    onOpenSession: (String, String) -> Unit,
) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val tick by vm.tick.collectAsState()
    val snapshot = remember(tick, computerId) { engine.newSessionSnapshot(computerId) }
    var starting by remember { mutableStateOf<String?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        HootHeader(
            title = {
                Text(
                    engine.text("common.newSession"),
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.foreground,
                )
            },
            onBack = onClose,
        )
        if (snapshot == null) {
            Box(modifier = Modifier.fillMaxSize())
        } else if (snapshot.loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(16.dp, colors.muted)
            }
        } else if (snapshot.agents.isEmpty()) {
            Box(
                modifier = Modifier.fillMaxSize().padding(horizontal = 32.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = snapshot.emptyText,
                    color = colors.muted,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                    textAlign = TextAlign.Center,
                )
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(top = 8.dp),
            ) {
                snapshot.agents.forEach { agent ->
                    val interaction = remember { MutableInteractionSource() }
                    val pressed by interaction.collectIsPressedAsState()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 44.dp)
                            .background(if (pressed) colors.accent else Color.Transparent)
                            .clickable(
                                interactionSource = interaction,
                                indication = null,
                                enabled = starting == null,
                                onClick = {
                                    if (starting != null) return@clickable
                                    starting = agent.id
                                    scope.launch {
                                        val result = engine.newSession(
                                            computerId,
                                            root,
                                            worktreePath,
                                            agent.id,
                                        )
                                        starting = null
                                        when (result) {
                                            is ActionResultUi.Ok -> {
                                                if (fromTabs) {
                                                    vm.requestTab(result.sessionId)
                                                    onClose()
                                                } else {
                                                    onClose()
                                                    onOpenSession(computerId, result.sessionId)
                                                }
                                            }
                                            is ActionResultUi.Failed -> failure = result.message
                                        }
                                    }
                                },
                            )
                            .padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(10.dp),
                    ) {
                        Box(modifier = Modifier.width(18.dp), contentAlignment = Alignment.Center) {
                            AgentMark(agent.harness, 16.dp)
                        }
                        Text(
                            text = agent.title,
                            color = colors.foreground,
                            fontSize = 15.sp,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                        )
                        if (starting == agent.id) {
                            Spinner(16.dp, colors.muted)
                        }
                    }
                }
            }
        }
    }
    failure?.let { message ->
        MessageDialog(
            title = engine.text("common.couldNotStartSession"),
            message = message,
            onDismiss = { failure = null },
        )
    }
}

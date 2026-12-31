package dev.hootcode.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.AgentMark
import dev.hootcode.mobile.theme.Hairline
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.StateLight
import dev.hootcode.mobile.uniffi.HomeSnapshot
import dev.hootcode.mobile.uniffi.PlaceTap
import dev.hootcode.mobile.uniffi.UiPairedComputer
import dev.hootcode.mobile.uniffi.UiPlaceRow
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
private fun BannerText(text: String) {
    val colors = LocalHootColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .padding(top = 2.dp, bottom = 8.dp)
            .height(40.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(colors.accent)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = text, color = colors.muted, fontSize = 14.sp)
    }
}

@Composable
private fun GroupLabel(text: String) {
    val colors = LocalHootColors.current
    Text(
        text = text,
        color = colors.muted,
        fontSize = 13.sp,
        fontWeight = FontWeight.Medium,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp),
    )
}

@Composable
private fun Branch(text: String) {
    val colors = LocalHootColors.current
    if (text.isEmpty()) return
    Row(
        modifier = Modifier
            .padding(start = 6.dp)
            .height(20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        IconView("git-branch", 12.dp, colors.muted)
        Text(
            text = text,
            color = colors.muted,
            fontSize = 13.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
    }
}

@Composable
private fun MissingBadge(text: String) {
    val colors = LocalHootColors.current
    Box(
        modifier = Modifier
            .padding(start = 6.dp)
            .height(18.dp)
            .border(Hairline, colors.border, RoundedCornerShape(5.dp))
            .padding(horizontal = 5.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, color = colors.muted, fontSize = 11.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun NeedsYouRow(vm: HootViewModel, row: dev.hootcode.mobile.uniffi.UiNeedsYouRow, onPress: () -> Unit) {
    val colors = LocalHootColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .rowClick(onPress, colors.accent)
            .padding(start = 16.dp, end = 16.dp, top = 9.dp, bottom = 9.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(modifier = Modifier.width(18.dp).height(20.dp), contentAlignment = Alignment.Center) {
            AgentMark(row.toolId, 16.dp)
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = row.name,
                color = colors.foreground,
                fontSize = 15.sp,
                lineHeight = 20.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = row.whereText,
                color = colors.muted,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
        Box(modifier = Modifier.height(20.dp), contentAlignment = Alignment.Center) {
            StateLight(row.state)
        }
    }
}

@Composable
private fun PlaceRow(vm: HootViewModel, place: UiPlaceRow, missingText: String, onPress: () -> Unit) {
    val colors = LocalHootColors.current
    val padLeft = if (place.own) 16.dp else 44.dp
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .rowClick(onPress, colors.accent)
            .padding(start = padLeft, end = 16.dp)
            .then(
                if (place.hasSessions) Modifier.padding(vertical = 9.dp)
                else Modifier.height(48.dp),
            ),
        verticalAlignment = if (place.hasSessions) Alignment.Top else Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (place.own) {
            Box(modifier = Modifier.width(18.dp).height(20.dp), contentAlignment = Alignment.Center) {
                IconView("folder", 18.dp, colors.foreground)
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Row(
                modifier = Modifier.height(20.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = place.name,
                    color = colors.foreground,
                    fontSize = 15.sp,
                    lineHeight = 20.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Branch(place.branch)
                if (place.missing) MissingBadge(missingText)
            }
            if (place.hasSessions) {
                Row(
                    modifier = Modifier.padding(top = 4.dp).height(18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (place.chips.isNotEmpty()) {
                        place.chips.forEach { chip ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                AgentMark(chip.toolId, 14.dp)
                                StateLight(chip.state)
                            }
                        }
                        if (place.moreChips > 0) {
                            Text(
                                text = "+${place.moreChips}",
                                color = colors.muted,
                                fontSize = 13.sp,
                                lineHeight = 18.sp,
                            )
                        }
                    } else {
                        place.lead?.let { lead ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                AgentMark(lead.toolId, 14.dp)
                                Text(
                                    text = lead.name,
                                    color = colors.foreground,
                                    fontSize = 13.sp,
                                    lineHeight = 18.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.alpha(0.7f).weight(1f, fill = false),
                                )
                            }
                        }
                    }
                }
            }
        }
        if (place.summaryState != null) {
            Box(modifier = Modifier.height(20.dp), contentAlignment = Alignment.Center) {
                StateLight(place.summaryState!!)
            }
        }
    }
}

/** The paired home: the sessions that need the user, and the projects' folders and worktrees. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    vm: HootViewModel,
    computer: UiPairedComputer,
    onOpenSession: (String, String) -> Unit,
    onConnect: (String?) -> Unit,
    onNewSession: (String, String, String?) -> Unit,
) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val tick by vm.tick.collectAsState()
    val app = remember(tick, computer.id) { engine.appSnapshot() }
    val home = remember(tick, computer.id) { engine.homeSnapshot(computer.id) }
    var refreshing by remember { mutableStateOf(false) }
    var showMenu by remember { mutableStateOf(false) }
    var pendingRemove by remember { mutableStateOf(false) }
    var placeFailure by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(refreshing) {
        if (refreshing) {
            delay(600)
            refreshing = false
        }
    }

    val name = home?.name ?: computer.name

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        HootHeader(
            title = {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { showMenu = true }
                        .padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = name,
                        color = colors.foreground,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    IconView("chevron-down", 14.dp, colors.muted)
                }
            },
        )
        if (home != null) {
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    refreshing = true
                    engine.reconnect(computer.id)
                    engine.focused(computer.id)
                },
                modifier = Modifier.fillMaxSize(),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(top = 6.dp, bottom = 24.dp),
                ) {
                    if (home.link != "connected") {
                        val linkText = home.linkText ?: ""
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp)
                                .padding(top = 2.dp, bottom = 8.dp)
                                .height(40.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(colors.accent)
                                .padding(horizontal = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = linkText,
                                color = colors.muted,
                                fontSize = 14.sp,
                                modifier = Modifier.weight(1f, fill = false),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (home.needsPair) {
                                Text(
                                    text = engine.text("computers.pair"),
                                    color = colors.foreground,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable {
                                            onConnect(home.repairAddress.takeIf { it.isNotEmpty() })
                                        }
                                        .padding(horizontal = 6.dp, vertical = 4.dp),
                                )
                            }
                        }
                    } else if (home.oldHoot) {
                        BannerText(home.oldHootText ?: "")
                    }
                    if (home.needsYou.isNotEmpty()) {
                        GroupLabel(engine.text("sidebar.needsYou"))
                        home.needsYou.forEach { row ->
                            NeedsYouRow(vm, row) { onOpenSession(computer.id, row.sessionId) }
                        }
                    }
                    if (home.showProjectsLabel) {
                        GroupLabel(engine.text("sidebar.projects"))
                    }
                    val missingText = engine.text("projects.missing")
                    home.places.forEach { place ->
                        PlaceRow(vm, place, missingText) {
                            scope.launch {
                                when (val tap = engine.openPlace(computer.id, place.root, place.path)) {
                                    is PlaceTap.Session -> onOpenSession(computer.id, tap.sessionId)
                                    is PlaceTap.NewSession ->
                                        onNewSession(computer.id, tap.root, tap.worktreePath)
                                    is PlaceTap.Failed -> placeFailure = tap.message
                                    PlaceTap.Nothing -> {}
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showMenu) {
        val computers = app.computers
        val options = computers.map { paired ->
            if (paired.id == computer.id) "${paired.name} ✓" else paired.name
        } + engine.text("computers.addComputerButton") + engine.formatText("phone.removeMenu", listOf(name))
        ChoiceDialog(
            options = options,
            destructiveIndex = computers.size + 1,
            onPick = { index ->
                when {
                    index < computers.size -> engine.chooseComputer(computers[index].id)
                    index == computers.size -> onConnect(null)
                    else -> pendingRemove = true
                }
            },
            onDismiss = { showMenu = false },
        )
    }
    if (pendingRemove) {
        ConfirmDialog(
            title = engine.formatText("phone.removeTitle", listOf(name)),
            confirmLabel = engine.text("common.remove"),
            dismissLabel = engine.text("common.cancel"),
            destructive = true,
            onConfirm = { engine.removeComputer(computer.id) },
            onDismiss = { pendingRemove = false },
        )
    }
    placeFailure?.let { message ->
        MessageDialog(
            title = engine.text("sessions.couldNotOpen"),
            message = message,
            onDismiss = { placeFailure = null },
        )
    }
}

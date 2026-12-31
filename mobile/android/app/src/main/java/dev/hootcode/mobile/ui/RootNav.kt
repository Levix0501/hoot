package dev.hootcode.mobile.ui

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.LocalHootColors

@Composable
fun RootNav(vm: HootViewModel, nav: NavHostController) {
    val colors = LocalHootColors.current
    val tick by vm.tick.collectAsState()
    val deepLink by vm.deepLink.collectAsState()
    val activeComputer = remember(tick) { vm.engine.appSnapshot().activeComputer }
    var handledLink by remember { mutableStateOf<String?>(null) }
    val currentRoute = nav.currentBackStackEntry?.destination?.route

    LaunchedEffect(deepLink, currentRoute) {
        val link = deepLink
        if (link != null && link != handledLink) {
            handledLink = link
            if (nav.currentBackStackEntry?.destination?.route?.startsWith("pair") != true) {
                nav.navigate("pair")
            }
        } else if (link == null) {
            handledLink = null
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        NavHost(navController = nav, startDestination = "root") {
            composable("root") {
                val computer = activeComputer
                if (computer != null) {
                    HomeScreen(
                        vm = vm,
                        computer = computer,
                        onOpenSession = { computerId, sessionId ->
                            nav.navigate("session/$computerId/$sessionId")
                        },
                        onConnect = { address ->
                            val route = if (address != null) {
                                "connect?address=${Uri.encode(address)}"
                            } else {
                                "connect"
                            }
                            nav.navigate(route)
                        },
                        onNewSession = { computerId, root, worktreePath ->
                            nav.navigate(newRoute(computerId, root, worktreePath, fromTabs = false))
                        },
                    )
                } else {
                    ConnectScreen(
                        vm = vm,
                        onScan = { nav.navigate("scan") },
                        onOtherWays = { nav.navigate("pair") },
                    )
                }
            }
            composable(
                route = "connect?address={address}",
                arguments = listOf(navArgument("address") { type = NavType.StringType; defaultValue = "" }),
            ) { entry ->
                val address = entry.arguments?.getString("address").orEmpty().ifEmpty { null }
                Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
                    HootHeader(onBack = { nav.popBackStack() })
                    Box(modifier = Modifier.weight(1f)) {
                        ConnectScreen(
                            vm = vm,
                            onScan = { nav.navigate("scan") },
                            onOtherWays = {
                                val route = if (address != null) {
                                    "pair?address=${Uri.encode(address)}"
                                } else {
                                    "pair"
                                }
                                nav.navigate(route)
                            },
                        )
                    }
                }
            }
            composable("scan") {
                ScanScreen(
                    vm = vm,
                    onClose = { nav.popBackStack() },
                    onPaired = { nav.popBackStack("root", false) },
                )
            }
            composable(
                route = "pair?address={address}",
                arguments = listOf(navArgument("address") { type = NavType.StringType; defaultValue = "" }),
            ) { entry ->
                val address = entry.arguments?.getString("address").orEmpty().ifEmpty { null }
                PairSheet(
                    vm = vm,
                    prefillAddress = address,
                    onDone = {
                        nav.popBackStack("root", false)
                        vm.clearDeepLink()
                    },
                    onBack = {
                        nav.popBackStack()
                        vm.clearDeepLink()
                    },
                )
            }
            composable(
                route = "new?computerId={computerId}&root={root}&worktree={worktree}&tabs={tabs}",
                arguments = listOf(
                    navArgument("computerId") { type = NavType.StringType },
                    navArgument("root") { type = NavType.StringType },
                    navArgument("worktree") {
                        type = NavType.StringType
                        nullable = true
                        defaultValue = null
                    },
                    navArgument("tabs") { type = NavType.StringType; defaultValue = "0" },
                ),
            ) { entry ->
                val computerId = entry.arguments?.getString("computerId").orEmpty()
                val root = entry.arguments?.getString("root").orEmpty()
                val worktree = entry.arguments?.getString("worktree")
                val tabs = entry.arguments?.getString("tabs") == "1"
                NewSessionSheet(
                    vm = vm,
                    computerId = computerId,
                    root = root,
                    worktreePath = worktree,
                    fromTabs = tabs,
                    onClose = { nav.popBackStack() },
                    onOpenSession = { id, sessionId -> nav.navigate("session/$id/$sessionId") },
                )
            }
            composable(
                route = "session/{computerId}/{sessionId}",
                arguments = listOf(
                    navArgument("computerId") { type = NavType.StringType },
                    navArgument("sessionId") { type = NavType.StringType },
                ),
            ) { entry ->
                val computerId = entry.arguments?.getString("computerId").orEmpty()
                val sessionId = entry.arguments?.getString("sessionId").orEmpty()
                SessionScreen(
                    vm = vm,
                    computerId = computerId,
                    sessionId = sessionId,
                    onBack = { nav.popBackStack() },
                    onReplaceSession = { next ->
                        nav.navigate("session/$computerId/$next") {
                            popUpTo(entry.destination.id) { inclusive = true }
                        }
                    },
                    onNewSession = { id, root, worktreePath ->
                        nav.navigate(newRoute(id, root, worktreePath, fromTabs = true))
                    },
                )
            }
        }
    }
}

private fun newRoute(
    computerId: String,
    root: String,
    worktreePath: String?,
    fromTabs: Boolean,
): String {
    val worktree = worktreePath?.let { "&worktree=${Uri.encode(it)}" }.orEmpty()
    return "new?computerId=${Uri.encode(computerId)}&root=${Uri.encode(root)}$worktree&tabs=${if (fromTabs) "1" else "0"}"
}

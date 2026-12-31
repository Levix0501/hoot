package dev.hootcode.mobile

import android.content.Intent
import android.content.res.Configuration
import android.database.ContentObserver
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.navigation.compose.rememberNavController
import dev.hootcode.mobile.theme.DarkColors
import dev.hootcode.mobile.theme.LightColors
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.LocalMotionFrame
import dev.hootcode.mobile.theme.LocalReducedMotion
import dev.hootcode.mobile.ui.MessageDialog
import dev.hootcode.mobile.ui.RootNav

class MainActivity : ComponentActivity() {
    private val vm: HootViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleIntent(intent)
        setContent {
            val dark = isSystemInDarkTheme()
            val colors = if (dark) DarkColors else LightColors
            var reduced by remember { mutableStateOf(isReducedMotion()) }
            DisposableEffect(Unit) {
                val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
                    override fun onChange(selfChange: Boolean) {
                        reduced = isReducedMotion()
                    }
                }
                contentResolver.registerContentObserver(
                    Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
                    false,
                    observer,
                )
                onDispose { contentResolver.unregisterContentObserver(observer) }
            }
            val frame = remember { mutableLongStateOf(0L) }
            LaunchedEffect(Unit) {
                while (true) {
                    withFrameNanos { frame.longValue = it }
                }
            }
            val alert by vm.alert.collectAsState()
            CompositionLocalProvider(
                LocalHootColors provides colors,
                LocalMotionFrame provides frame,
                LocalReducedMotion provides reduced,
            ) {
                val view = LocalView.current
                SideEffect {
                    val controller = WindowCompat.getInsetsController(window, view)
                    controller.isAppearanceLightStatusBars = !dark
                    controller.isAppearanceLightNavigationBars = !dark
                }
                val navController = rememberNavController()
                Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
                    RootNav(vm, navController)
                }
                alert?.let { current ->
                    MessageDialog(
                        title = current.title,
                        message = current.message ?: "",
                        onDismiss = { vm.dismissAlert() },
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        vm.updateLocales()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        vm.updateLocales()
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.dataString
        if (data != null && data.startsWith("hoot://pair?")) {
            vm.onDeepLink(data)
        }
    }

    private fun isReducedMotion(): Boolean {
        val scale = Settings.Global.getFloat(
            contentResolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            1f,
        )
        return scale == 0f
    }
}

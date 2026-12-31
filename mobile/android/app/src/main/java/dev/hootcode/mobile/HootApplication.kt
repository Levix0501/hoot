package dev.hootcode.mobile

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import dev.hootcode.mobile.tls.NativePlatformBridge
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.HootObserver
import dev.hootcode.mobile.uniffi.UiInvalidation

/** Receives the engine's invalidations on its worker thread; the view model sets the listener. */
class EngineObserver : HootObserver {
    @Volatile
    var listener: ((List<UiInvalidation>) -> Unit)? = null

    override fun onInvalidations(events: List<UiInvalidation>) {
        listener?.invoke(events)
    }
}

/** What the app holds for its lifetime: the engine and the native platform behind it. */
class AppContainer(application: Application) {
    val platform = NativePlatformBridge(application)
    val observer = EngineObserver()
    val engine: HootEngine = HootEngine(platform, observer)
}

class HootApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                container.engine.setActive(true)
                container.engine.focusedAll()
            }

            override fun onStop(owner: LifecycleOwner) {
                container.engine.setActive(false)
            }
        })
    }
}

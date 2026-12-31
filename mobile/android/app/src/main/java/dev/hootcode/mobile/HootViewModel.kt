package dev.hootcode.mobile

import android.app.Application
import android.content.res.Resources
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.UiInvalidation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

data class AlertUi(val title: String, val message: String?)

/** The bridge between the Rust engine and Compose: snapshots pulled on each invalidation. */
class HootViewModel(application: Application) : AndroidViewModel(application) {
    private val container = (application as HootApplication).container
    val engine: HootEngine = container.engine

    private val _tick = MutableStateFlow(0L)
    /** Increments whenever anything the screens show may have changed. */
    val tick: StateFlow<Long> = _tick

    private val _alert = MutableStateFlow<AlertUi?>(null)
    val alert: StateFlow<AlertUi?> = _alert

    private val _deepLink = MutableStateFlow<String?>(null)
    /** A `hoot://pair?...` link the app was opened with. */
    val deepLink: StateFlow<String?> = _deepLink

    private val _nextTab = MutableStateFlow<String?>(null)
    /** The session a place's tabs asked the session screen to show next. */
    val nextTab: StateFlow<String?> = _nextTab

    init {
        container.observer.listener = { events ->
            viewModelScope.launch(Dispatchers.Main.immediate) {
                for (event in events) {
                    if (event is UiInvalidation.Alert) {
                        _alert.value = AlertUi(event.title, event.message)
                    }
                }
                _tick.value = _tick.value + 1
            }
        }
        updateLocales()
    }

    fun updateLocales() {
        val locales = Resources.getSystem().configuration.locales
        val tags = (0 until locales.size()).map { index -> locales[index].toLanguageTag() }
            .filter { it.isNotBlank() }
        if (tags.isNotEmpty()) engine.setLocales(tags)
    }

    fun dismissAlert() {
        _alert.value = null
    }

    fun onDeepLink(link: String) {
        _deepLink.value = link
    }

    fun clearDeepLink() {
        _deepLink.value = null
    }

    fun requestTab(sessionId: String) {
        _nextTab.value = sessionId
    }

    fun clearNextTab() {
        _nextTab.value = null
    }
}

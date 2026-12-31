package dev.hootcode.mobile.ui

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.uniffi.PairOutcome
import kotlinx.coroutines.launch

private data class PairProblem(val error: String, val address: String)

private fun isCodeError(error: String): Boolean =
    error == "wrong-code" || error == "expired" || error == "locked"

/**
 * Pairs by the link a computer gives, or by its address and the code it
 * shows, starting with those where only the code is to be typed.
 */
@Composable
fun PairSheet(vm: HootViewModel, prefillAddress: String?, onDone: () -> Unit, onBack: () -> Unit) {
    val colors = LocalHootColors.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val deepLink by vm.deepLink.collectAsState()

    var byLink by remember { mutableStateOf(prefillAddress.isNullOrEmpty()) }
    var link by remember { mutableStateOf("") }
    var address by remember { mutableStateOf(prefillAddress ?: "") }
    var code by remember { mutableStateOf("") }
    var pairing by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<PairProblem?>(null) }
    val addressFocus = remember { FocusRequester() }
    val codeFocus = remember { FocusRequester() }
    val linkFocus = remember { FocusRequester() }

    LaunchedEffect(deepLink) {
        val incoming = deepLink
        if (incoming != null) {
            byLink = true
            link = incoming
            problem = null
        }
    }
    LaunchedEffect(Unit) {
        when {
            byLink && link.isEmpty() -> linkFocus.requestFocus()
            !byLink && address.isEmpty() -> addressFocus.requestFocus()
            !byLink -> codeFocus.requestFocus()
        }
    }

    val ready = if (byLink) link.trim().isNotEmpty() else address.trim().isNotEmpty() && engine.isPairingCode(code)

    suspend fun run(addressText: String, start: suspend () -> PairOutcome): String? {
        if (pairing) return null
        pairing = true
        problem = null
        val result = try {
            start()
        } catch (_: Exception) {
            PairOutcome.Failed("unreachable", addressText)
        }
        pairing = false
        return when (result) {
            is PairOutcome.Ok -> {
                onDone()
                null
            }
            is PairOutcome.Failed -> {
                val shownAddress = result.address.ifEmpty { addressText }
                problem = PairProblem(result.error, shownAddress)
                result.error
            }
        }
    }

    fun connect(typed: String = code) {
        if (pairing) return
        scope.launch {
            if (byLink) {
                val trimmed = link.trim()
                if (trimmed.isEmpty()) return@launch
                val targetAddress = engine.pairingLinkAddress(trimmed)
                if (targetAddress == null) {
                    problem = PairProblem("invalid-link", "")
                } else {
                    run(targetAddress) { engine.pairByLink(trimmed) }
                }
                return@launch
            }
            val tried = address.trim()
            if (tried.isEmpty() || !engine.isPairingCode(typed)) return@launch
            if (!engine.isValidAddress(tried)) {
                problem = PairProblem("invalid-address", tried)
                return@launch
            }
            val error = run(tried) { engine.pairByAddress(tried, typed) }
            if (error != null && isCodeError(error)) {
                code = ""
                codeFocus.requestFocus()
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
    ) {
        HootHeader(
            title = {
                Text(
                    vm.engine.text("computers.addComputerButton"),
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.foreground,
                )
            },
            onBack = onBack,
        )
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 420.dp)
                    .padding(20.dp),
                verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp),
            ) {
                if (byLink) {
                    PairField(
                        value = link,
                        onChange = { link = it },
                        placeholder = "hoot://pair?…",
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Go,
                            autoCorrectEnabled = false,
                        ),
                        keyboardActions = KeyboardActions(onGo = { connect() }),
                        focusRequester = linkFocus,
                    )
                } else {
                    PairField(
                        value = address,
                        onChange = { address = it },
                        placeholder = "192.168.1.20",
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Next,
                            autoCorrectEnabled = false,
                        ),
                        keyboardActions = KeyboardActions(onNext = { codeFocus.requestFocus() }),
                        focusRequester = addressFocus,
                    )
                    PairField(
                        value = code,
                        onChange = { text ->
                            val typed = text.filter { it.isDigit() }.take(6)
                            val changed = typed != code
                            code = typed
                            // As the desktop does, once the code is whole.
                            if (typed.length == 6 && changed) connect(typed)
                        },
                        placeholder = "000000",
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.NumberPassword,
                            imeAction = ImeAction.Go,
                        ),
                        keyboardActions = KeyboardActions(onGo = { connect() }),
                        focusRequester = codeFocus,
                        letterSpacing = 8.sp,
                        tabular = true,
                    )
                }
                problem?.let {
                    Text(
                        text = vm.engine.pairErrorText(it.error, it.address),
                        color = colors.destructive,
                        fontSize = 14.sp,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
                PillButton(
                    label = vm.engine.text("computers.connect"),
                    onPress = { connect() },
                    disabled = !ready,
                    busy = pairing,
                )
                OtherWayButton(
                    label = vm.engine.text(
                        if (byLink) "computers.usePairingCode" else "computers.usePairingLink",
                    ),
                    onPress = {
                        byLink = !byLink
                        problem = null
                    },
                    disabled = pairing,
                )
            }
        }
    }
}

@Composable
private fun PairField(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    focusRequester: FocusRequester,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    letterSpacing: androidx.compose.ui.unit.TextUnit = 0.sp,
    tabular: Boolean = false,
) {
    val colors = LocalHootColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(52.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(colors.field)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            keyboardOptions = keyboardOptions,
            keyboardActions = keyboardActions,
            cursorBrush = SolidColor(colors.foreground),
            textStyle = TextStyle(
                color = colors.foreground,
                fontSize = 17.sp,
                letterSpacing = letterSpacing,
                fontFeatureSettings = if (tabular) "tnum" else null,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .focusRequester(focusRequester),
            decorationBox = { inner ->
                androidx.compose.foundation.layout.Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) {
                        Text(text = placeholder, color = colors.faint, fontSize = 17.sp)
                    }
                    inner()
                }
            },
        )
    }
}

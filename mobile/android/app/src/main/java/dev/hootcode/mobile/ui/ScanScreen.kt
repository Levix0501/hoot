package dev.hootcode.mobile.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import dev.hootcode.mobile.HootViewModel
import dev.hootcode.mobile.theme.IconView
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.uniffi.PairOutcome
import java.util.concurrent.Executors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.math.min

/** How long a QR code that failed to pair is passed over while the camera reads it again. */
private const val RETRY_SAME_CODE_MS = 3_000L

private const val FRAME_SHARE = 0.62f
private const val FRAME_MAX_DP = 300f
private const val CORNER_RADIUS_DP = 24f
private const val CORNER_LINE_DP = 28f

private data class ScanProblem(val error: String, val address: String)

private class QrAnalyzer(private val onCode: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val reader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
            ),
        )
    }

    @Volatile
    var paused: Boolean = false

    override fun analyze(image: ImageProxy) {
        try {
            if (paused) return
            val plane = image.planes[0]
            val buffer = plane.buffer
            val data = ByteArray(buffer.remaining())
            buffer.get(data)
            val source = PlanarYUVLuminanceSource(
                data,
                plane.rowStride,
                image.height,
                0,
                0,
                image.width,
                image.height,
                false,
            )
            val bitmap = BinaryBitmap(HybridBinarizer(source))
            val result = reader.decodeWithState(bitmap)
            onCode(result.text)
        } catch (_: NotFoundException) {
            // Nothing is in view yet.
        } catch (_: Exception) {
            // A frame the decoder could not read.
        } finally {
            image.close()
        }
    }
}

/**
 * The scanner: the camera all over the page, which pairs the phone with the
 * computer whose QR code it sees. Any other QR code is passed over.
 */
@Composable
fun ScanScreen(vm: HootViewModel, onClose: () -> Unit, onPaired: () -> Unit) {
    val context = LocalContext.current
    val engine = vm.engine
    val scope = rememberCoroutineScope()
    val darkTheme = LocalHootColors.current.scheme == "dark"
    val lifecycleOwner = LocalLifecycleOwner.current
    val view = LocalView.current

    var granted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED,
        )
    }
    val launcher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { allowed -> granted = allowed }
    LaunchedEffect(Unit) {
        if (!granted) launcher.launch(Manifest.permission.CAMERA)
    }

    DisposableEffect(Unit) {
        val activity = context.findActivity()
        val controller = activity?.window?.let { WindowCompat.getInsetsController(it, view) }
        controller?.isAppearanceLightStatusBars = false
        controller?.isAppearanceLightNavigationBars = false
        onDispose {
            controller?.isAppearanceLightStatusBars = !darkTheme
            controller?.isAppearanceLightNavigationBars = !darkTheme
        }
    }

    var pairing by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<ScanProblem?>(null) }
    var failed by remember { mutableStateOf<Pair<String, Long>?>(null) }
    val previewView = remember {
        PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
    }
    val busy = remember { booleanArrayOf(false) }
    val handler = remember { object { var onCode: (String) -> Unit = {} } }
    val analyzer = remember { QrAnalyzer { data -> handler.onCode(data) } }

    fun handleCode(data: String) {
        if (busy[0]) return
        val address = engine.pairingLinkAddress(data) ?: return
        val last = failed
        val now = System.currentTimeMillis()
        if (last != null && last.first == data && now - last.second < RETRY_SAME_CODE_MS) return
        busy[0] = true
        pairing = true
        problem = null
        analyzer.paused = true
        scope.launch {
            val result = try {
                engine.pairByLink(data)
            } catch (_: Exception) {
                PairOutcome.Failed("unreachable", address)
            }
            busy[0] = false
            pairing = false
            analyzer.paused = false
            when (result) {
                is PairOutcome.Ok -> onPaired()
                is PairOutcome.Failed -> {
                    problem = ScanProblem(result.error, result.address.ifEmpty { address })
                    failed = data to System.currentTimeMillis()
                }
            }
        }
    }
    handler.onCode = { data -> scope.launch(Dispatchers.Main.immediate) { handleCode(data) } }

    DisposableEffect(granted, lifecycleOwner) {
        if (!granted) return@DisposableEffect onDispose {}
        val executor = Executors.newSingleThreadExecutor()
        val future = ProcessCameraProvider.getInstance(context)
        var provider: ProcessCameraProvider? = null
        future.addListener(
            {
                try {
                    provider = future.get()
                    val preview = Preview.Builder().build().also {
                        it.setSurfaceProvider(previewView.surfaceProvider)
                    }
                    val analysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .build()
                    analysis.setAnalyzer(executor, analyzer)
                    provider?.unbindAll()
                    provider?.bindToLifecycle(
                        lifecycleOwner,
                        CameraSelector.DEFAULT_BACK_CAMERA,
                        preview,
                        analysis,
                    )
                } catch (_: Exception) {
                    // No camera: the page stays black.
                }
            },
            ContextCompat.getMainExecutor(context),
        )
        onDispose {
            try {
                provider?.unbindAll()
            } catch (_: Exception) {
            }
            executor.shutdown()
        }
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        val density = LocalDensity.current
        val sideDp = min(min(maxWidth.value, maxHeight.value) * FRAME_SHARE, FRAME_MAX_DP).dp
        val topPill = (maxHeight + sideDp) / 2 + 20.dp
        if (granted) {
            AndroidView(
                factory = { previewView },
                modifier = Modifier.fillMaxSize(),
            )
        }
        Canvas(modifier = Modifier.fillMaxSize()) {
            val cornerRadius = CORNER_RADIUS_DP.dp.toPx()
            val cornerLine = CORNER_LINE_DP.dp.toPx()
            val side = min(min(size.width, size.height) * FRAME_SHARE, FRAME_MAX_DP.dp.toPx())
            val left = (size.width - side) / 2f
            val top = (size.height - side) / 2f
            val right = left + side
            val bottom = top + side
            val r = cornerRadius
            val reach = r + cornerLine

            val hole = Path().apply {
                fillType = PathFillType.EvenOdd
                addRect(Rect(0f, 0f, size.width, size.height))
                addRoundRect(
                    androidx.compose.ui.geometry.RoundRect(
                        Rect(left, top, right, bottom),
                        CornerRadius(r, r),
                    ),
                )
            }
            drawPath(hole, Color.Black.copy(alpha = 0.45f))

            val corners = Path().apply {
                // Top-left
                moveTo(left, top + reach)
                lineTo(left, top + r)
                arcTo(Rect(left, top, left + 2 * r, top + 2 * r), 180f, 90f, false)
                lineTo(left + reach, top)
                // Top-right
                moveTo(right - reach, top)
                lineTo(right - r, top)
                arcTo(Rect(right - 2 * r, top, right, top + 2 * r), 270f, 90f, false)
                lineTo(right, top + reach)
                // Bottom-right
                moveTo(right, bottom - reach)
                lineTo(right, bottom - r)
                arcTo(Rect(right - 2 * r, bottom - 2 * r, right, bottom), 0f, 90f, false)
                lineTo(right - reach, bottom)
                // Bottom-left
                moveTo(left + reach, bottom)
                lineTo(left + r, bottom)
                arcTo(Rect(left, bottom - 2 * r, left + 2 * r, bottom), 90f, 90f, false)
                lineTo(left, bottom - reach)
            }
            drawPath(
                corners,
                Color.White,
                style = Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
            )
        }
        if (pairing) {
            Box(
                modifier = Modifier
                    .size(sideDp)
                    .align(Alignment.Center)
                    .clip(RoundedCornerShape(CORNER_RADIUS_DP.dp))
                    .background(Color.Black.copy(alpha = 0.6f)),
                contentAlignment = Alignment.Center,
            ) {
                Spinner(32.dp, Color.White)
            }
        }
        problem?.let {
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = topPill)
                    .widthIn(max = maxWidth * 0.85f)
                    .clip(RoundedCornerShape(20.dp))
                    .background(Color.Black.copy(alpha = 0.7f))
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            ) {
                Text(
                    text = engine.pairErrorText(it.error, it.address),
                    color = Color.White,
                    fontSize = 15.sp,
                    lineHeight = 20.sp,
                    textAlign = TextAlign.Center,
                )
            }
        }
        val closeInteraction = remember { MutableInteractionSource() }
        val pressed by closeInteraction.collectIsPressedAsState()
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .statusBarsPadding()
                .padding(start = 16.dp, top = 8.dp)
                .size(44.dp)
                .alpha(if (pressed) 0.6f else 1f)
                .clip(CircleShape)
                .background(Color(60, 60, 62, 179))
                .clickable(
                    interactionSource = closeInteraction,
                    indication = null,
                    onClick = onClose,
                ),
            contentAlignment = Alignment.Center,
        ) {
            IconView("x", 22.dp, Color.White)
        }
        // Keep the density reference used for future measurement tweaks.
        @Suppress("UNUSED_VARIABLE")
        val unusedDensity = density
    }
}

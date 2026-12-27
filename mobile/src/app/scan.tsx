import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type LayoutRectangle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { pairingAddress, readPairingLink } from '../../../src/shared/remote'
import { pairByLink } from '../state/hoot'
import { Icon } from '../ui/icon'
import { useMessages } from '../ui/messages'
import { usePairing } from '../ui/pairing'
import { Spinner } from '../ui/spinner'
import { pairErrorText } from '../ui/texts'

/**
 * How long a QR code that failed to pair is passed over, as the camera
 * reads it again and again while it is in view: another code, as the one
 * the computer shows next, is tried at once.
 */
const RETRY_SAME_CODE_MS = 3_000

/** The frame's side: this much of the page's shorter side, but no more than this, as on a tablet. */
const FRAME_SHARE = 0.62
const FRAME_MAX = 300

const CORNER_RADIUS = 24
/** How far the frame's lines go on from its corners. */
const CORNER_LINE = 28

/** The frame a QR code is held in: its corners, and the page around it darker than what it holds. */
function Frame({ page, size }: { page: LayoutRectangle; size: number }) {
  const { width, height } = page
  const left = (width - size) / 2
  const top = (height - size) / 2
  const right = left + size
  const bottom = top + size
  const r = CORNER_RADIUS
  const reach = r + CORNER_LINE
  const arc = `a${r} ${r} 0 0 1`
  const hole =
    `M${left + r} ${top}H${right - r}${arc} ${r} ${r}V${bottom - r}${arc} ${-r} ${r}` +
    `H${left + r}${arc} ${-r} ${-r}V${top + r}${arc} ${r} ${-r}z`
  const corners =
    `M${left} ${top + reach}V${top + r}${arc} ${r} ${-r}H${left + reach}` +
    `M${right - reach} ${top}H${right - r}${arc} ${r} ${r}V${top + reach}` +
    `M${right} ${bottom - reach}V${bottom - r}${arc} ${-r} ${r}H${right - reach}` +
    `M${left + reach} ${bottom}H${left + r}${arc} ${-r} ${-r}V${bottom - reach}`
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Path d={`M0 0H${width}V${height}H0z${hole}`} fill="rgba(0, 0, 0, 0.45)" fillRule="evenodd" />
      <Path d={corners} fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round" />
    </Svg>
  )
}

/**
 * The scanner: the camera all over the page, which pairs the phone with the
 * computer whose QR code it sees. Any other QR code is passed over.
 */
export default function Scan() {
  const t = useMessages()
  const insets = useSafeAreaInsets()
  const [permission] = useCameraPermissions()
  const { pairing, problem, run } = usePairing()
  const [page, setPage] = useState<LayoutRectangle | null>(null)
  const failed = useRef<{ data: string; at: number } | null>(null)
  const size =
    page === null ? 0 : Math.min(Math.min(page.width, page.height) * FRAME_SHARE, FRAME_MAX)

  const scanned = async ({ data }: BarcodeScanningResult) => {
    const target = readPairingLink(data)
    if (target === null) return
    const last = failed.current
    if (last !== null && last.data === data && Date.now() - last.at < RETRY_SAME_CODE_MS) return
    const error = await run(pairingAddress(target), () => pairByLink(target))
    if (error !== null) failed.current = { data, at: Date.now() }
  }

  return (
    <View style={styles.page} onLayout={({ nativeEvent }) => setPage(nativeEvent.layout)}>
      {permission?.granted && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={pairing ? undefined : (result) => void scanned(result)}
        />
      )}
      {page !== null && (
        <>
          <Frame page={page} size={size} />
          {pairing && (
            <View style={[styles.pairing, { width: size, height: size }]}>
              <Spinner size={32} color="#ffffff" />
            </View>
          )}
          {problem !== null && (
            <View style={[styles.problem, { top: (page.height + size) / 2 + 20 }]}>
              <Text style={styles.problemText}>
                {pairErrorText(problem.error, problem.address, t)}
              </Text>
            </View>
          )}
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.common.close}
        onPress={() => router.back()}
        style={({ pressed }) => [
          styles.close,
          { top: insets.top + 8, left: insets.left + 16 },
          pressed && styles.pressed,
        ]}
      >
        <Icon name="x" size={22} color="#ffffff" />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000' },
  pairing: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: CORNER_RADIUS,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  problem: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '85%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  problemText: { color: '#ffffff', fontSize: 15, lineHeight: 20, textAlign: 'center' },
  close: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(60, 60, 62, 0.7)',
  },
  pressed: { opacity: 0.6 },
})

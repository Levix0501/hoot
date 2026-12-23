import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  formatAddress,
  isPairingCode,
  PAIRING_CODE_LENGTH,
  pairingTarget,
  parseAddress,
  readPairingLink,
  type PairingTarget,
} from '../../../src/shared/remote'
import type { PairingPlace } from '../remote/pairing'
import { pair, type PairError } from '../state/hoot'
import { useMessages } from '../ui/messages'
import { Spinner } from '../ui/spinner'
import { pairErrorText } from '../ui/texts'
import { useColors } from '../ui/theme'

/** Whether a failure is the code's, which the user types again. */
const isCodeError = (error: PairError | null) =>
  error === 'wrong-code' || error === 'expired' || error === 'locked'

/**
 * How long a QR code that failed to pair is passed over, as the camera
 * reads it again and again while it is in view: another code, as the one
 * the computer shows next, is tried at once.
 */
const RETRY_SAME_CODE_MS = 3_000

/** The widest the camera shows, as on a tablet. */
const MAX_CAMERA_SIZE = 360

/** The route's query as a pairing link opened from outside the app gives it. */
function queryOf(params: Record<string, string | string[] | undefined>): Map<string, string[]> {
  return new Map(
    Object.entries(params).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, Array.isArray(value) ? value : [value]]],
    ),
  )
}

/** The first address of a pairing link, as the address field shows it. */
function shownAddress({ hosts, port }: PairingTarget): string {
  return formatAddress({ host: hosts[0]!, port })
}

/**
 * Pairs with a computer: by the QR code that its Settings › Computers shows
 * beside the pairing code, or by the address and the code typed, as
 * another computer pairs with it. A pairing link opened from the phone's
 * own camera fills them in, and pairs once the user taps Pair, so that no
 * link from elsewhere pairs the phone unasked.
 */
export default function Pair() {
  const t = useMessages()
  const colors = useColors()
  const params = useLocalSearchParams<{ address?: string }>()
  const linked = useMemo(
    () => pairingTarget(queryOf(params as Record<string, string | string[] | undefined>)),
    [params],
  )
  const [permission, requestPermission] = useCameraPermissions()
  const [typingChosen, setTyping] = useState(linked !== null)
  // Without the camera, which the system no longer asks for, the address and the code are typed.
  const denied = permission !== null && !permission.granted && !permission.canAskAgain
  const typing = typingChosen || denied
  const [address, setAddress] = useState(
    linked !== null ? shownAddress(linked) : (params.address ?? ''),
  )
  const [code, setCode] = useState(linked?.code ?? '')
  const [pairing, setPairing] = useState(false)
  const [error, setError] = useState<{ error: PairError; address: string } | null>(null)
  const codeField = useRef<ComponentRef<typeof TextInput>>(null)
  const busy = useRef(false)
  const failed = useRef<{ data: string; at: number } | null>(null)
  const asked = useRef(false)
  const { width } = useWindowDimensions()
  const cameraSize = Math.min(width - 40, MAX_CAMERA_SIZE)
  const ready = address.trim() !== '' && isPairingCode(code) && !pairing

  // The camera is asked for once; without it, the address and the code are typed.
  useEffect(() => {
    if (typing || permission === null || permission.granted || asked.current) return
    asked.current = true
    void requestPermission().then((answer) => {
      if (!answer.granted) setTyping(true)
    })
  }, [typing, permission, requestPermission])

  /**
   * Pairs at `place` and shows the computer's tasks, or says why not, with
   * the address the user knows it by; one pairing at a time.
   */
  const run = async (
    place: PairingPlace,
    typed: string,
    shown: string,
  ): Promise<PairError | null> => {
    busy.current = true
    setPairing(true)
    setError(null)
    const result = await pair(place, typed).catch(() => ({
      ok: false as const,
      error: 'unreachable' as const,
    }))
    busy.current = false
    setPairing(false)
    if (result.ok) {
      router.dismissTo('/')
      return null
    }
    setError({ error: result.error, address: shown })
    return result.error
  }

  const scanned = ({ data }: BarcodeScanningResult) => {
    if (busy.current) return
    const target = readPairingLink(data)
    // Another QR code than a computer's: passed over.
    if (target === null) return
    const last = failed.current
    if (last !== null && last.data === data && Date.now() - last.at < RETRY_SAME_CODE_MS) return
    void run(target, target.code, shownAddress(target)).then((failure) => {
      failed.current = failure === null ? null : { data, at: Date.now() }
    })
  }

  const submit = async (typed = code) => {
    const tried = address.trim()
    if (tried === '' || !isPairingCode(typed) || busy.current) return
    const parsed = parseAddress(tried)
    if (parsed === null) {
      setError({ error: 'invalid-address', address: tried })
      return
    }
    // What the link filled in, untouched: paired with every address it gave, and its computer only.
    const place: PairingPlace =
      linked !== null && tried === shownAddress(linked) && typed === linked.code
        ? linked
        : { hosts: [parsed.host], port: parsed.port }
    if (isCodeError(await run(place, typed, tried))) {
      setCode('')
      codeField.current?.focus()
    }
  }

  /** Back to the camera: asked for again where the system still asks, else in Settings. */
  const scan = () => {
    setError(null)
    if (permission?.granted) setTyping(false)
    else if (denied) void Linking.openSettings()
    else {
      void requestPermission().then((answer) => {
        if (answer.granted) setTyping(false)
      })
    }
  }

  const errorText = error !== null && (
    <Text style={[styles.error, { color: colors.destructive }]}>
      {pairErrorText(error.error, error.address, t)}
    </Text>
  )

  if (!typing) {
    return (
      <View style={styles.scanner}>
        <View
          style={[
            styles.camera,
            { width: cameraSize, height: cameraSize, backgroundColor: colors.field },
          ]}
        >
          {permission?.granted && (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={pairing ? undefined : scanned}
            />
          )}
          {pairing && (
            <View style={[StyleSheet.absoluteFill, styles.veil]}>
              <Spinner size={24} color="#ffffff" />
            </View>
          )}
        </View>
        {errorText}
        <Pressable
          hitSlop={8}
          onPress={() => {
            setError(null)
            setTyping(true)
          }}
          style={styles.secondary}
        >
          <Text style={[styles.secondaryText, { color: colors.foreground }]}>
            {t.phone.enterManually}
          </Text>
        </Pressable>
      </View>
    )
  }

  const field = [styles.field, { backgroundColor: colors.field, color: colors.foreground }]
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.form}>
        <TextInput
          style={field}
          value={address}
          onChangeText={setAddress}
          placeholder="192.168.1.20"
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={linked === null && address === ''}
          keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'url'}
          returnKeyType="next"
          onSubmitEditing={() => codeField.current?.focus()}
        />
        <TextInput
          ref={codeField}
          autoFocus={linked === null && address !== ''}
          style={[field, styles.code]}
          value={code}
          onChangeText={(text) => {
            const typed = text.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH)
            setCode(typed)
            // As the desktop does, once the code is whole.
            if (typed.length === PAIRING_CODE_LENGTH && typed !== code) void submit(typed)
          }}
          placeholder="000000"
          placeholderTextColor={colors.faint}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          maxLength={PAIRING_CODE_LENGTH}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        {errorText}
        <Pressable
          disabled={!ready}
          onPress={() => void submit()}
          style={({ pressed }) => [
            styles.primary,
            { backgroundColor: colors.foreground, opacity: !ready ? 0.3 : pressed ? 0.8 : 1 },
          ]}
        >
          {pairing ? (
            <Spinner size={16} color={colors.background} />
          ) : (
            <Text style={[styles.primaryText, { color: colors.background }]}>
              {t.computers.pair}
            </Text>
          )}
        </Pressable>
        <Pressable hitSlop={8} onPress={scan} style={styles.secondary}>
          <Text style={[styles.secondaryText, { color: colors.foreground }]}>
            {t.phone.scanQrCode}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scanner: { alignItems: 'center', padding: 20, gap: 12 },
  camera: { borderRadius: 16, overflow: 'hidden' },
  veil: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  form: { padding: 20, gap: 12 },
  field: { height: 48, borderRadius: 10, paddingHorizontal: 14, fontSize: 17 },
  code: { letterSpacing: 8, fontVariant: ['tabular-nums'] },
  error: { fontSize: 14 },
  primary: {
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryText: { fontSize: 16, fontWeight: '600' },
  secondary: { alignSelf: 'center', paddingVertical: 8 },
  secondaryText: { fontSize: 15, fontWeight: '500' },
})

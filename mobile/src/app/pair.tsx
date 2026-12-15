import { router, useLocalSearchParams } from 'expo-router'
import { useRef, useState, type ComponentRef } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { isPairingCode, PAIRING_CODE_LENGTH } from '../../../src/shared/remote'
import { pair, type PairError } from '../state/hoot'
import { Spinner } from '../ui/spinner'
import { pairErrorText } from '../ui/texts'
import { useColors } from '../ui/theme'

/** Whether a failure is the code's, which the user types again. */
const isCodeError = (error: PairError | null) =>
  error === 'wrong-code' || error === 'expired' || error === 'locked'

/**
 * Pairs with a computer: the address and the code that its Settings ›
 * Computers shows, as another computer pairs with it.
 */
export default function Pair() {
  const colors = useColors()
  const params = useLocalSearchParams<{ address?: string }>()
  const [address, setAddress] = useState(params.address ?? '')
  const [code, setCode] = useState('')
  const [pairing, setPairing] = useState(false)
  const [error, setError] = useState<{ error: PairError; address: string } | null>(null)
  const codeField = useRef<ComponentRef<typeof TextInput>>(null)
  const ready = address.trim() !== '' && isPairingCode(code) && !pairing

  const submit = async (typed = code) => {
    if (address.trim() === '' || !isPairingCode(typed) || pairing) return
    setPairing(true)
    setError(null)
    const tried = address.trim()
    const result = await pair(tried, typed).catch(() => ({
      ok: false as const,
      error: 'unreachable' as const,
    }))
    setPairing(false)
    if (result.ok) {
      router.dismiss()
      router.push({ pathname: '/[computer]', params: { computer: result.computer.id } })
      return
    }
    setError({ error: result.error, address: tried })
    if (isCodeError(result.error)) {
      setCode('')
      codeField.current?.focus()
    }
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
          autoFocus={params.address === undefined}
          keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'url'}
          returnKeyType="next"
          onSubmitEditing={() => codeField.current?.focus()}
        />
        <TextInput
          ref={codeField}
          autoFocus={params.address !== undefined}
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
        {error !== null && (
          <Text style={[styles.error, { color: colors.destructive }]}>
            {pairErrorText(error.error, error.address)}
          </Text>
        )}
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
            <Text style={[styles.primaryText, { color: colors.background }]}>Pair</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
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
})

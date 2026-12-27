import { useLocalSearchParams } from 'expo-router'
import { useRef, useState, type ComponentRef } from 'react'
import { Platform, ScrollView, StyleSheet, Text, TextInput } from 'react-native'
import {
  isPairingCode,
  PAIRING_CODE_LENGTH,
  pairingAddress,
  pairingLink,
  pairingTarget,
  parseAddress,
  readPairingLink,
} from '../../../src/shared/remote'
import { pair, pairByLink, type PairError } from '../state/hoot'
import { useMessages } from '../ui/messages'
import { OtherWayButton, PillButton, usePairing } from '../ui/pairing'
import { pairErrorText } from '../ui/texts'
import { useColors } from '../ui/theme'

/** Whether a failure is the code's, which the user types again. */
const isCodeError = (error: PairError | null) =>
  error === 'wrong-code' || error === 'expired' || error === 'locked'

/** The pairing link that opened the page, from its route's query; empty for none. */
function linkOf(params: Record<string, string | string[] | undefined>): string {
  const query = new Map(
    Object.entries(params).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, Array.isArray(value) ? value : [value]]],
    ),
  )
  const target = pairingTarget(query)
  return target === null ? '' : pairingLink(target)
}

/**
 * Pairs by the link a computer gives, or by its address and the code it
 * shows, starting with those where only the code is to be typed.
 */
function PairingForm({ linked, known }: { linked: string; known: string }) {
  const t = useMessages()
  const colors = useColors()
  const { pairing, problem, setProblem, run } = usePairing()
  const [byLink, setByLink] = useState(known === '')
  const [link, setLink] = useState(linked)
  const [address, setAddress] = useState(known)
  const [code, setCode] = useState('')
  const codeField = useRef<ComponentRef<typeof TextInput>>(null)
  const ready = byLink ? link.trim() !== '' : address.trim() !== '' && isPairingCode(code)

  const connect = async (typed = code) => {
    if (byLink) {
      if (link.trim() === '') return
      const target = readPairingLink(link.trim())
      if (target === null) setProblem({ error: 'invalid-link', address: '' })
      else await run(pairingAddress(target), () => pairByLink(target))
      return
    }
    const tried = address.trim()
    if (tried === '' || !isPairingCode(typed)) return
    const place = parseAddress(tried)
    if (place === null) {
      setProblem({ error: 'invalid-address', address: tried })
      return
    }
    const error = await run(tried, () => pair({ hosts: [place.host], port: place.port }, typed))
    if (isCodeError(error)) {
      setCode('')
      codeField.current?.focus()
    }
  }

  const field = [styles.field, { backgroundColor: colors.field, color: colors.foreground }]
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
    >
      {byLink ? (
        <TextInput
          accessibilityLabel={t.computers.pairingLink}
          style={field}
          value={link}
          onChangeText={setLink}
          placeholder="hoot://pair?…"
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={link === ''}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => void connect()}
        />
      ) : (
        <>
          <TextInput
            accessibilityLabel={t.computers.address}
            style={field}
            value={address}
            onChangeText={setAddress}
            placeholder="192.168.1.20"
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus={address === ''}
            keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'url'}
            returnKeyType="next"
            onSubmitEditing={() => codeField.current?.focus()}
          />
          <TextInput
            ref={codeField}
            accessibilityLabel={t.computers.pairingCode}
            style={[field, styles.code]}
            value={code}
            onChangeText={(text) => {
              const typed = text.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH)
              setCode(typed)
              // As the desktop does, once the code is whole.
              if (typed.length === PAIRING_CODE_LENGTH && typed !== code) void connect(typed)
            }}
            placeholder="000000"
            placeholderTextColor={colors.faint}
            autoFocus={address !== ''}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            maxLength={PAIRING_CODE_LENGTH}
            returnKeyType="go"
            onSubmitEditing={() => void connect()}
          />
        </>
      )}
      {problem !== null && (
        <Text style={[styles.error, { color: colors.destructive }]}>
          {pairErrorText(problem.error, problem.address, t)}
        </Text>
      )}
      <PillButton
        label={t.computers.connect}
        disabled={!ready}
        busy={pairing}
        onPress={() => void connect()}
      />
      <OtherWayButton
        label={byLink ? t.computers.usePairingCode : t.computers.usePairingLink}
        disabled={pairing}
        onPress={() => {
          setByLink(!byLink)
          setProblem(null)
        }}
      />
    </ScrollView>
  )
}

/**
 * The ways to pair without the scanner. A pairing link opened from outside,
 * as by the phone's own camera, is filled in, and pairs once the user taps
 * Connect, so that no link from elsewhere pairs the phone unasked. Another
 * one opened meanwhile takes its place.
 */
export default function Pair() {
  const params = useLocalSearchParams()
  const linked = linkOf(params)
  const known = typeof params.address === 'string' ? params.address : ''
  return <PairingForm key={linked} linked={linked} known={known} />
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: 20, gap: 12 },
  field: {
    height: 52,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontSize: 17,
    // Said, as iOS shows a field in the view of an earlier one, whose spacing it would keep.
    letterSpacing: 0,
  },
  code: { letterSpacing: 8, fontVariant: ['tabular-nums'] },
  error: { fontSize: 14, marginHorizontal: 4 },
})

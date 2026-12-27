import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import type { PairError, PairResult } from '../state/hoot'
import { Icon, type IconName } from './icon'
import { Spinner } from './spinner'
import { useColors } from './theme'

/** What the pages that pair the phone with a computer share. */

/** Why a pairing failed, with the address the user knows the computer by. */
export interface PairingProblem {
  error: PairError
  address: string
}

/** Pairs with one computer at a time, and shows its tasks, or says in `problem` why it did not. */
export function usePairing() {
  const [pairing, setPairing] = useState(false)
  const [problem, setProblem] = useState<PairingProblem | null>(null)
  // Known at once, not with the next render: before it, the camera may read a QR code again.
  const busy = useRef(false)

  /** Pairs with the computer at `address` as `start` does, unless it is pairing already. */
  const run = async (
    address: string,
    start: () => Promise<PairResult>,
  ): Promise<PairError | null> => {
    if (busy.current) return null
    busy.current = true
    setPairing(true)
    setProblem(null)
    const result = await start().catch(() => ({
      ok: false as const,
      error: 'unreachable' as const,
    }))
    busy.current = false
    setPairing(false)
    if (result.ok) {
      router.dismissTo('/')
      return null
    }
    setProblem({ error: result.error, address })
    return result.error
  }

  return { pairing, problem, setProblem, run }
}

/** The one thing to do on a page, across its foot. */
export function PillButton({
  label,
  icon,
  onPress,
  disabled = false,
  busy = false,
}: {
  label: string
  icon?: IconName
  onPress(): void
  disabled?: boolean
  busy?: boolean
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: colors.foreground, opacity: disabled ? 0.3 : pressed ? 0.8 : 1 },
      ]}
    >
      {busy ? (
        <Spinner size={20} color={colors.background} />
      ) : (
        <>
          {icon !== undefined && <Icon name={icon} size={22} color={colors.background} />}
          <Text style={[styles.pillText, { color: colors.background }]}>{label}</Text>
        </>
      )}
    </Pressable>
  )
}

/** Another way than the page's own, under its button. */
export function OtherWayButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string
  onPress(): void
  disabled?: boolean
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.other, pressed && styles.pressed]}
    >
      <Text style={[styles.otherText, { color: colors.muted }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 24,
    paddingVertical: 8,
    borderRadius: 26,
  },
  pillText: { fontSize: 17, fontWeight: '600' },
  other: { alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 14 },
  otherText: { fontSize: 16, fontWeight: '500' },
  pressed: { opacity: 0.5 },
})

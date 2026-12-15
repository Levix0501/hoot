import { Animated, Easing, StyleSheet, View } from 'react-native'
import type { SessionState } from '../../../src/renderer/lib/session-state'
import { SharedLoop, useSharedLoop } from './motion'
import { Spinner } from './spinner'
import { useColors, type Colors } from './theme'

/** How long the waiting light takes to dim and light up again, as on the desktop. */
const PULSE_MS = 1_000

/** The desktop's pulse: down to half and back, on this curve each way. */
const PULSE = new SharedLoop((value) => {
  const half = (toValue: number) =>
    Animated.timing(value, {
      toValue,
      duration: PULSE_MS / 2,
      easing: Easing.bezier(0.4, 0, 0.6, 1),
      useNativeDriver: true,
    })
  return Animated.sequence([half(1), half(0)])
})

const PULSE_OPACITY = PULSE.value.interpolate({ inputRange: [0, 1], outputRange: [1, 0.5] })

/**
 * The amber dot of a session waiting for the user, which dims and lights up
 * again in step with every other one; it stays lit when the system reduces
 * motion.
 */
function WaitingDot({ color }: { color: string }) {
  useSharedLoop(PULSE)
  return <Animated.View style={[styles.dot, { backgroundColor: color, opacity: PULSE_OPACITY }]} />
}

function Shape({ state, colors }: { state: SessionState; colors: Colors }) {
  switch (state) {
    case 'starting':
      return <Spinner size={12} color={colors.muted} />
    case 'working':
      // 70% of the color of the text beside it.
      return <Spinner size={12} color={colors.foreground} opacity={0.7} />
    case 'waiting':
      return <WaitingDot color={colors.waiting} />
    case 'done':
      return <View style={[styles.dot, { backgroundColor: colors.done }]} />
    case 'idle':
    case 'running':
      return <View style={[styles.dot, { backgroundColor: colors.idle }]} />
    case 'error':
    case 'ended-unexpectedly':
      return <View style={[styles.dot, { backgroundColor: colors.error }]} />
    case 'ended':
      return <View style={[styles.dot, styles.hollow, { borderColor: colors.muted }]} />
    case 'offline':
      return <View style={[styles.dot, { backgroundColor: colors.offline }]} />
  }
}

/** A session's light, as the desktop shows it, in a place as wide whatever the state. */
export function StateLight({ state }: { state: SessionState }) {
  const colors = useColors()
  return (
    <View style={styles.room}>
      <Shape state={state} colors={colors} />
    </View>
  )
}

const styles = StyleSheet.create({
  room: { width: 14, height: 14, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hollow: { borderWidth: 1.5, backgroundColor: 'transparent' },
})

import { Animated, Easing } from 'react-native'
import { Icon } from './icon'
import { SharedLoop, useSharedLoop } from './motion'

/** How long a spinner takes to turn once, as on the desktop. */
const TURN_MS = 1_000

const TURN = new SharedLoop((value) =>
  Animated.timing(value, {
    toValue: 1,
    duration: TURN_MS,
    easing: Easing.linear,
    useNativeDriver: true,
  }),
)

const ROTATE = TURN.value.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })

/**
 * The desktop's spinner, Lucide's loader, turning at a steady pace in step
 * with every other one; it stands still when the system reduces motion.
 */
export function Spinner({
  size,
  color,
  opacity = 1,
}: {
  size: number
  color: string
  opacity?: number
}) {
  useSharedLoop(TURN)
  return (
    <Animated.View style={{ opacity, transform: [{ rotate: ROTATE }] }}>
      <Icon name="loader-circle" size={size} color={color} />
    </Animated.View>
  )
}

import { useEffect, useState } from 'react'
import { AccessibilityInfo, Animated } from 'react-native'

/** Whether the system asks for less motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (live) setReduced(value)
    })
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => {
      live = false
      subscription.remove()
    }
  }, [])
  return reduced
}

/**
 * An animation that every view showing it shares, so that they all move in
 * step, as the desktop's do: it runs, over and over, while one of them
 * shows, and rests at its start otherwise.
 */
export class SharedLoop {
  readonly value = new Animated.Value(0)
  private views = 0
  private running: Animated.CompositeAnimation | null = null

  constructor(private readonly animation: (value: Animated.Value) => Animated.CompositeAnimation) {}

  /** A view shows it; returns what tells that the view no longer does. */
  show(): () => void {
    this.views += 1
    if (this.running === null) {
      this.running = Animated.loop(this.animation(this.value))
      this.running.start()
    }
    return () => {
      this.views -= 1
      if (this.views > 0 || this.running === null) return
      this.running.stop()
      this.running = null
      // The views still bound to it, as while the system reduces motion, show it at rest.
      this.value.setValue(0)
    }
  }
}

/**
 * Runs `loop` for a view while the system does not ask for less motion. The
 * view stays bound to it either way: one bound to an animation that ran
 * keeps where it stopped, whatever the view's own style says.
 */
export function useSharedLoop(loop: SharedLoop): void {
  const reduced = useReducedMotion()
  useEffect(() => (reduced ? undefined : loop.show()), [loop, reduced])
}

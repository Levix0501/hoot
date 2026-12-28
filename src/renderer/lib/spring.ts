/**
 * How the cards of the main area and the handles between them move: as a
 * spring does, soon under way and slow to settle, without overshooting. The
 * duration is in milliseconds.
 */
export const SPRING = {
  duration: 320,
  easing:
    'linear(0, 0.065, 0.204, 0.362, 0.509, 0.635, 0.737, 0.815, 0.872, 0.914, 0.944, 0.964, 0.978, 0.987, 0.993, 0.996, 1)',
} as const

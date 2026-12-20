/**
 * Starting the Tasks page's queue by itself: the most of this computer's
 * issues to have under way at once, which Hoot starts the queue's first
 * issue to reach whenever fewer are, as its start button would. An issue is
 * under way from its start until its worktree is gone, merged or discarded.
 */

/** The limits the user can pick, the most issues under way at once. */
export const AUTO_START_LIMITS = [1, 2, 3, 4, 5] as const

/** The limit while Hoot starts nothing by itself, as until the user picks one. */
export const AUTO_START_OFF = 0

/** A kept limit as Hoot takes it: one of `AUTO_START_LIMITS`, else off. */
export function autoStartLimitOf(value: unknown): number {
  return (AUTO_START_LIMITS as readonly unknown[]).includes(value)
    ? (value as number)
    : AUTO_START_OFF
}

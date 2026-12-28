/** A width and a height, in CSS pixels. */
interface Size {
  width: number
  height: number
}

/** The size the window opens at on a screen with room for it. */
const OPENING_SIZE: Size = { width: 1280, height: 820 }

/** The smallest size the window can be given. */
const SMALLEST_SIZE: Size = { width: 480, height: 600 }

/** `length` brought within `min` and `max`, in whole pixels. */
function clamp(length: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(length, max)))
}

/**
 * The size the window opens at, and the smallest it can be given, on
 * `platform` (a `process.platform` value), where the menu bar and the Dock,
 * or the taskbar, leave `workArea` of the screen free. It opens at
 * {@link OPENING_SIZE}, or as much of that as fits into the area on macOS, and
 * into 85% of its width and 80% of its height on Windows. On Windows it can
 * also be made as low as an area lower than its smallest height, as the
 * taskbar would otherwise cover its lower edge.
 */
export function windowSize(
  platform: string,
  workArea: Size,
): Size & { minWidth: number; minHeight: number } {
  const windows = platform === 'win32'
  const minWidth = SMALLEST_SIZE.width
  const minHeight = windows ? Math.min(SMALLEST_SIZE.height, workArea.height) : SMALLEST_SIZE.height
  return {
    width: clamp(workArea.width * (windows ? 0.85 : 1), minWidth, OPENING_SIZE.width),
    height: clamp(workArea.height * (windows ? 0.8 : 1), minHeight, OPENING_SIZE.height),
    minWidth,
    minHeight,
  }
}

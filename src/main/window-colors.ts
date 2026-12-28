/**
 * The color of the window's frame in each appearance, the sidebar's in
 * src/renderer/index.css. It is the window's background, so that nothing else
 * shows before the page paints.
 */
const COLORS = {
  light: { background: '#fafafa' },
  dark: { background: '#111111' },
}

/** The window's background in the dark appearance or the light one. */
export function windowBackground(dark: boolean): string {
  return (dark ? COLORS.dark : COLORS.light).background
}

/**
 * How what is shown over a page looks: as Hoot's own popovers do (see src/renderer/index.css), in
 * the colors of the system rather than of the page.
 */

/** The styles of what it is on. */
export const SURFACE = `
  border-radius: 12px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 18%), 0 0 0 1px light-dark(rgb(0 0 0 / 8%), rgb(255 255 255 / 12%));
  background: light-dark(oklch(1 0 0), oklch(0.222 0 0));
  color: light-dark(oklch(0.269 0 0), oklch(0.97 0 0));
  color-scheme: light dark;
  font: 14px/20px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
`

/** The rules for what is in it. */
export const CONTENTS = `
  small {
    display: block;
    opacity: 0.6;
    font-size: 13px;
  }
  button {
    display: flex;
    align-items: center;
    flex: none;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    outline: none;
    background: light-dark(oklch(0.269 0 0 / 7%), oklch(0.97 0 0 / 10%));
    color: inherit;
    font: inherit;
    font-weight: 500;
  }
  button:hover {
    background: light-dark(oklch(0.269 0 0 / 12%), oklch(0.97 0 0 / 16%));
  }
  button:focus-visible {
    box-shadow: 0 0 0 3px light-dark(oklch(0.708 0 0 / 50%), oklch(0.556 0 0 / 50%));
  }
  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
`

/** Icons of Lucide's, by the path that draws each in a square of 24 pixels. */
export const ICONS = {
  check: 'M20 6 9 17l-5-5',
  copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2',
  cross: 'M18 6 6 18M6 6l12 12',
  languages: 'm5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6',
}

export function icon(name: keyof typeof ICONS): SVGElement {
  const drawn = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  drawn.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', ICONS[name])
  drawn.append(path)
  return drawn
}

/** Gives a popover a root of its own, with these styles, which none of the page's styles reach. */
export function styledRoot(host: HTMLElement, styles: string): ShadowRoot {
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  // Some pages darken what is behind each dialog and popover, whichever it is.
  sheet.replaceSync(`:host::backdrop { display: none !important; } ${styles}`)
  root.adoptedStyleSheets = [sheet]
  return root
}

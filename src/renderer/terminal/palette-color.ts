import type { ColorScheme } from './themes'

/** One pixel to draw a color on, whose bytes tell what it is on the screen. */
let pixel: CanvasRenderingContext2D | undefined

/**
 * An opaque color of the interface's palette in an appearance, as `#rrggbb`,
 * whatever the window's appearance is: what an element under the class of
 * that appearance has (see index.css).
 */
export function paletteColor(field: 'background' | 'foreground', scheme: ColorScheme): string {
  const scope = document.createElement('div')
  scope.className = scheme
  const probe = scope.appendChild(document.createElement('span'))
  probe.style.color = `var(--${field})`
  document.body.append(scope)
  const { color } = getComputedStyle(probe)
  scope.remove()

  pixel ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  pixel.fillStyle = color
  pixel.fillRect(0, 0, 1, 1)
  const [red, green, blue] = pixel.getImageData(0, 0, 1, 1).data
  return `#${[red, green, blue].map((part) => part!.toString(16).padStart(2, '0')).join('')}`
}

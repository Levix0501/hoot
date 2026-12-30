import { useId } from 'react'
import type { Appearance } from '../../../shared/appearance'
import { cn } from '../../lib/utils'
import type { ColorScheme } from '../../terminal/themes'

/** The size of the drawing, which scales to the width it is given. */
const WIDTH = 80
const HEIGHT = 50

/** The lengths of the bars standing for the sidebar's rows. */
const SIDEBAR_ROWS = [14, 11, 13]
/** The lengths of the bars standing for the lines of the main area, below its title. */
const LINES = [34, 27, 31]

/**
 * A Hoot window drawn small in the colors of one appearance, whatever the
 * window's own appearance is: the scheme's class gives the colors inside it.
 */
function WindowDrawing({ scheme, clipPath }: { scheme: ColorScheme; clipPath?: string }) {
  return (
    <g className={scheme} clipPath={clipPath}>
      <rect width={WIDTH} height={HEIGHT} className="fill-sidebar" />
      {SIDEBAR_ROWS.map((width, index) => (
        <rect
          key={width}
          x={6}
          y={10 + index * 7}
          width={width}
          height={2.5}
          rx={1.25}
          className="fill-sidebar-foreground/35"
        />
      ))}
      <rect
        x={26.5}
        y={5.5}
        width={48}
        height={39}
        rx={4}
        className="fill-background stroke-border"
      />
      <rect x={32} y={12} width={16} height={2.5} rx={1.25} className="fill-foreground/60" />
      {LINES.map((width, index) => (
        <rect
          key={width}
          x={32}
          y={20 + index * 7}
          width={width}
          height={2.5}
          rx={1.25}
          className="fill-foreground/20"
        />
      ))}
    </g>
  )
}

/**
 * What an appearance looks like: a Hoot window in light or dark colors, or for
 * the system's appearance its left half in light colors and its right half in
 * dark ones. Drawn in the page, it looks the same in either appearance of the
 * window.
 */
export function ThemePreview({
  appearance,
  className,
}: {
  appearance: Appearance
  className?: string
}) {
  const leftHalf = useId()
  const rightHalf = useId()
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className={cn('block h-auto w-full rounded-md border', className)}
      aria-hidden
      data-testid="theme-preview"
    >
      {appearance === 'system' ? (
        <>
          <defs>
            <clipPath id={leftHalf}>
              <rect width={WIDTH / 2} height={HEIGHT} />
            </clipPath>
            <clipPath id={rightHalf}>
              <rect x={WIDTH / 2} width={WIDTH / 2} height={HEIGHT} />
            </clipPath>
          </defs>
          <WindowDrawing scheme="light" clipPath={`url(#${leftHalf})`} />
          <WindowDrawing scheme="dark" clipPath={`url(#${rightHalf})`} />
        </>
      ) : (
        <WindowDrawing scheme={appearance} />
      )}
    </svg>
  )
}

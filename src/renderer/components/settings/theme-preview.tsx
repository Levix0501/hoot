import { useId } from 'react'
import type { Appearance } from '../../../shared/appearance'
import { terminalTheme, type ColorScheme } from '../../terminal/themes'

/** The size of the drawing, which scales to the card's width. */
const WIDTH = 160
const HEIGHT = 100
/** The radius of the window's corners. */
const RADIUS = 6
/** Where the main area's cards are down the window's frame, and how tall the header of each is. */
const CARD = { top: 12, bottom: 95, radius: 6, header: 13 }

/** Bars standing for the sidebar's rows: where each starts down the sidebar, and its length. */
const SIDEBAR_ROWS = [
  [20, 32],
  [30, 23],
  [40, 28],
  [50, 19],
] as const
/**
 * The main area's cards, the session's and the one beside it, with the
 * lengths of the bars standing for the lines of their terminals.
 */
const CARDS = [
  { left: 48, right: 109, lines: [44, 29, 37] },
  { left: 112, right: 155, lines: [24, 30, 17] },
] as const

/**
 * A Hoot window drawn small in the colors of one appearance, whatever the
 * window's own appearance is: the scheme's class gives the interface's colors
 * inside it, and the terminal's colors are its theme's.
 */
function WindowDrawing({ scheme, clipPath }: { scheme: ColorScheme; clipPath?: string }) {
  const terminal = terminalTheme(scheme)
  return (
    <g className={scheme} clipPath={clipPath} data-scheme={scheme}>
      <rect width={WIDTH} height={HEIGHT} className="fill-sidebar" />
      {SIDEBAR_ROWS.map(([y, width]) => (
        <rect
          key={y}
          x={8}
          y={y}
          width={width}
          height={4}
          rx={2}
          className="fill-sidebar-foreground/30"
        />
      ))}
      {CARDS.map(({ left, right, lines }) => (
        <g key={left} strokeWidth={1}>
          <rect
            x={left}
            y={CARD.top}
            width={right - left}
            height={CARD.bottom - CARD.top}
            rx={CARD.radius}
            className="fill-background stroke-border"
          />
          <path d={`M${left} ${CARD.top + CARD.header}H${right}`} className="stroke-border" />
          <rect
            x={left + 7}
            y={CARD.top + 5}
            width={18}
            height={3}
            rx={1.5}
            className="fill-foreground/50"
          />
          {lines.map((width, index) => (
            <rect
              key={width}
              x={left + 7}
              y={CARD.top + CARD.header + 8 + index * 9}
              width={width}
              height={3.5}
              rx={1.75}
              fill={terminal.brightBlack}
            />
          ))}
        </g>
      ))}
      <rect
        x={0.5}
        y={0.5}
        width={WIDTH - 1}
        height={HEIGHT - 1}
        rx={RADIUS - 0.5}
        fill="none"
        strokeWidth={1}
        className="stroke-border"
      />
    </g>
  )
}

/**
 * What an appearance looks like, as a card of the Appearance page shows it:
 * a Hoot window in light or dark colors, or for macOS's appearance its left
 * half in light colors and its right half in dark ones. Drawn in the page, it
 * looks the same in either appearance of the window.
 */
export function ThemePreview({ appearance }: { appearance: Appearance }) {
  const windowClip = useId()
  const rightHalfClip = useId()
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="block h-auto w-full"
      aria-hidden
      data-testid="theme-preview"
    >
      <defs>
        <clipPath id={windowClip}>
          <rect width={WIDTH} height={HEIGHT} rx={RADIUS} />
        </clipPath>
        <clipPath id={rightHalfClip}>
          <rect x={WIDTH / 2} width={WIDTH / 2} height={HEIGHT} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${windowClip})`}>
        {appearance === 'system' ? (
          <>
            <WindowDrawing scheme="light" />
            <WindowDrawing scheme="dark" clipPath={`url(#${rightHalfClip})`} />
          </>
        ) : (
          <WindowDrawing scheme={appearance} />
        )}
      </g>
    </svg>
  )
}

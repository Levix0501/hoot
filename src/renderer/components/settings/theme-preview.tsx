import { useId } from 'react'
import type { Appearance } from '../../../shared/appearance'
import { terminalTheme, type ColorScheme } from '../../terminal/themes'

/** The size of the drawing, which scales to the card's width. */
const WIDTH = 160
const HEIGHT = 100
/** The radius of the window's corners. */
const RADIUS = 6
/** The main area's card on the window's frame, and the first tab, chosen, which runs into it. */
const CARD = { left: 52, top: 15, right: 155, bottom: 95, radius: 7 }
const TAB = { top: 5, right: 86, radius: 4 }

/** The line around the tab and the card, in one, from the tab's upper left corner clockwise. */
const OUTLINE = [
  `M${CARD.left} ${TAB.top + TAB.radius}`,
  `a${TAB.radius} ${TAB.radius} 0 0 1 ${TAB.radius} ${-TAB.radius}`,
  `H${TAB.right - TAB.radius}`,
  `a${TAB.radius} ${TAB.radius} 0 0 1 ${TAB.radius} ${TAB.radius}`,
  `V${CARD.top - TAB.radius}`,
  `a${TAB.radius} ${TAB.radius} 0 0 0 ${TAB.radius} ${TAB.radius}`,
  `H${CARD.right - CARD.radius}`,
  `a${CARD.radius} ${CARD.radius} 0 0 1 ${CARD.radius} ${CARD.radius}`,
  `V${CARD.bottom - CARD.radius}`,
  `a${CARD.radius} ${CARD.radius} 0 0 1 ${-CARD.radius} ${CARD.radius}`,
  `H${CARD.left + CARD.radius}`,
  `a${CARD.radius} ${CARD.radius} 0 0 1 ${-CARD.radius} ${-CARD.radius}`,
  'Z',
].join('')

/** Bars standing for the other tabs' names: where each starts along the row, and its length. */
const TABS = [
  [94, 16],
  [118, 12],
] as const
/** Bars standing for the sidebar's rows: where each starts down the sidebar, and its length. */
const SIDEBAR_ROWS = [
  [20, 34],
  [30, 24],
  [40, 30],
  [50, 20],
] as const
/** Bars standing for the terminal's lines. */
const TERMINAL_LINES = [
  [26, 74],
  [35, 52],
  [44, 61],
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
      {TABS.map(([x, width]) => (
        <rect
          key={x}
          x={x}
          y={8}
          width={width}
          height={3}
          rx={1.5}
          className="fill-sidebar-foreground/25"
        />
      ))}
      <path d={OUTLINE} strokeWidth={1} className="fill-background stroke-border" />
      <rect x={58} y={8.5} width={18} height={3} rx={1.5} className="fill-foreground/50" />
      {TERMINAL_LINES.map(([y, width]) => (
        <rect
          key={y}
          x={CARD.left + 8}
          y={y}
          width={width}
          height={3.5}
          rx={1.75}
          fill={terminal.brightBlack}
        />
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

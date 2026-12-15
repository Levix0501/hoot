import Svg, { Path } from 'react-native-svg'

/** Lucide's icons, as the desktop uses them (ISC license). */
const PATHS = {
  plus: ['M5 12h14', 'M12 5v14'],
  'chevron-right': ['m9 18 6-6-6-6'],
  'arrow-up': ['m5 12 7-7 7 7', 'M12 19V5'],
  'arrow-down': ['M12 5v14', 'm19 12-7 7-7-7'],
  'arrow-left': ['m12 19-7-7 7-7', 'M19 12H5'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  'git-branch': [
    'M15 6a9 9 0 0 0-9 9V3',
    'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ],
  folder: [
    'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
  ],
  'square-terminal': [
    'm7 11 2-2-2-2',
    'M11 13h4',
    'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  ],
  'loader-circle': ['M21 12a9 9 0 1 1-6.219-8.56'],
  'pencil-sparkles': [
    'M10 3H8',
    'm15.007 5.008 3.987 3.986',
    'M20 15v4',
    'M21.174 6.813a2.82 2.82 0 0 0-3.986-3.987L3.842 16.175a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
    'M22 17h-4',
    'M4 5v4',
    'M6 7H2',
    'M9 2v2',
  ],
  keyboard: [
    'M10 8h.01',
    'M12 12h.01',
    'M14 8h.01',
    'M16 12h.01',
    'M18 8h.01',
    'M6 8h.01',
    'M7 16h10',
    'M8 12h.01',
    'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  ],
  'keyboard-off': [
    'M 20 4 A2 2 0 0 1 22 6',
    'M 22 6 L 22 16.41',
    'M 7 16 L 16 16',
    'M 9.69 4 L 20 4',
    'M14 8h.01',
    'M18 8h.01',
    'm2 2 20 20',
    'M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2',
    'M6 8h.01',
    'M8 12h.01',
  ],
  monitor: [
    'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M8 21h8',
    'M12 17v4',
  ],
} as const

export type IconName = keyof typeof PATHS

export function Icon({
  name,
  size = 18,
  color,
  strokeWidth = 2,
}: {
  name: IconName
  size?: number
  color: string
  strokeWidth?: number
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  )
}

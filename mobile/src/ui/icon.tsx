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
  play: ['M6 3l14 9-14 9V3z'],
  square: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z'],
  check: ['M20 6 9 17l-5-5'],
  'chevron-down': ['m6 9 6 6 6-6'],
  'square-pen': [
    'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7',
    'M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z',
  ],
  'file-text': [
    'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
    'M14 2v4a2 2 0 0 0 2 2h4',
    'M10 9H8',
    'M16 13H8',
    'M16 17H8',
  ],
  'rotate-ccw': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
  'signal-high': ['M2 20h.01', 'M7 20v-4', 'M12 20v-8', 'M17 20V8'],
  'signal-medium': ['M2 20h.01', 'M7 20v-4', 'M12 20v-8'],
  'signal-low': ['M2 20h.01', 'M7 20v-4'],
  'square-alert': [
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
    'M12 8v4',
    'M12 16h.01',
  ],
  ellipsis: [
    'M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z',
    'M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z',
    'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z',
  ],
  circle: ['M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z'],
  'circle-dashed': [
    'M10.1 2.182a10 10 0 0 1 3.8 0',
    'M13.9 21.818a10 10 0 0 1-3.8 0',
    'M17.609 3.721a10 10 0 0 1 2.69 2.7',
    'M2.182 13.9a10 10 0 0 1 0-3.8',
    'M20.279 17.609a10 10 0 0 1-2.7 2.69',
    'M21.818 10.1a10 10 0 0 1 0 3.8',
    'M3.721 6.391a10 10 0 0 1 2.7-2.69',
    'M6.391 20.279a10 10 0 0 1-2.69-2.7',
  ],
  'circle-check': ['M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z', 'm9 12 2 2 4-4'],
  'circle-x': ['M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z', 'm15 9-6 6', 'm9 9 6 6'],
} as const

export type IconName = keyof typeof PATHS

export function Icon({
  name,
  size = 18,
  color,
  strokeWidth = 2,
  fill,
}: {
  name: IconName
  size?: number
  color: string
  strokeWidth?: number
  /** Fills the shape, as the start button's triangle. */
  fill?: string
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
        <Path key={d} d={d} fill={fill ?? 'none'} />
      ))}
    </Svg>
  )
}

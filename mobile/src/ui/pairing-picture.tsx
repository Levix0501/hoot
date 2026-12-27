import Svg, { Circle, G, Path, Rect } from 'react-native-svg'
import { useColors, type Colors } from './theme'

/** The colors of the computer, whose own appearance is taken to be the phone's. */
const COMPUTER = {
  light: {
    edge: '#cfd0d4',
    base: '#dcdde0',
    screen: '#f7f7f8',
    dialog: '#ffffff',
    border: 'rgba(26, 28, 31, 0.1)',
    text: 'rgba(26, 28, 31, 0.13)',
    picked: 'rgba(26, 28, 31, 0.6)',
    button: 'rgba(26, 28, 31, 0.06)',
  },
  dark: {
    edge: '#4a4a4d',
    base: '#38383a',
    screen: '#101011',
    dialog: '#232324',
    border: 'rgba(255, 255, 255, 0.09)',
    text: 'rgba(255, 255, 255, 0.16)',
    picked: 'rgba(255, 255, 255, 0.6)',
    button: 'rgba(255, 255, 255, 0.07)',
  },
} satisfies Record<Colors['scheme'], object>

/** A line of text, as wide as given. */
function Line({ x, y, width, color }: { x: number; y: number; width: number; color: string }) {
  return <Rect x={x} y={y} width={width} height={4} rx={2} fill={color} />
}

/** An item of the settings' list: its icon and its name. */
function Item({ y, width, color }: { y: number; width: number; color: string }) {
  return (
    <>
      <Rect x={26} y={y} width={5} height={5} rx={1.5} fill={color} />
      <Line x={36} y={y + 0.5} width={width} color={color} />
    </>
  )
}

/** A QR code's 21 rows, with a bit for each of its 21 columns. */
const QR_ROWS = [
  0x1fca7f, 0x105b41, 0x17595d, 0x175a5d, 0x17535d, 0x105641, 0x1fd57f, 0x000100, 0x04f0be,
  0x02a50d, 0x054a81, 0x029f18, 0x11590a, 0x0014ad, 0x1fd231, 0x1052e8, 0x174f71, 0x174988,
  0x175dcf, 0x104510, 0x1fcb4d,
]

/** Its dark modules, each a little over the next, as a gap would show between them. */
const QR_CODE = QR_ROWS.flatMap((row, y) =>
  QR_ROWS.map((_, x) => ((row >> (20 - x)) & 1 ? `M${x} ${y}h1.05v1.05h-1.05z` : '')),
).join('')

/** A QR code, `size` wide with its white margin, in the middle of `x` and `y`. */
function QrCode({ x, y, size, border }: { x: number; y: number; size: number; border?: string }) {
  const margin = size / 10
  return (
    <G transform={`translate(${x - size / 2} ${y - size / 2})`}>
      <Rect width={size} height={size} rx={size / 15} fill="#ffffff" stroke={border} />
      <G transform={`translate(${margin} ${margin}) scale(${(size - 2 * margin) / 21})`}>
        <Path d={QR_CODE} fill="#1a1c1f" />
      </G>
    </G>
  )
}

/** A computer whose settings show a QR code, and a phone in front of it that scans the code. */
export function PairingPicture() {
  const { scheme } = useColors()
  const computer = COMPUTER[scheme]
  return (
    <Svg viewBox="0 0 342 236" style={{ width: '100%', maxWidth: 342, aspectRatio: 342 / 236 }}>
      <Path d="M22 34h228a12 12 0 0 1 12 12v154H10V46a12 12 0 0 1 12-12z" fill={computer.edge} />
      <Path
        d="M22 37.5h228a8.5 8.5 0 0 1 8.5 8.5v154h-245V46a8.5 8.5 0 0 1 8.5-8.5z"
        fill={computer.screen}
      />
      <Path d="M0 200h272v3a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7z" fill={computer.base} />
      <Item y={57} width={34} color={computer.text} />
      <Item y={71} width={44} color={computer.text} />
      <Rect x={21} y={81} width={66} height={13} rx={3.5} fill={computer.button} />
      <Item y={85} width={40} color={computer.picked} />
      <Item y={99} width={38} color={computer.text} />
      <Item y={113} width={30} color={computer.text} />
      <Item y={127} width={42} color={computer.text} />
      <Rect
        x={97.5}
        y={50.5}
        width={117}
        height={137}
        rx={9}
        fill={computer.dialog}
        stroke={computer.border}
      />
      <Line x={107} y={60} width={46} color={computer.picked} />
      <QrCode x={156} y={114} size={78} border={scheme === 'light' ? computer.border : undefined} />
      <Rect x={133} y={163} width={46} height={14} rx={4.5} fill={computer.button} />
      <Line x={143} y={168} width={26} color={computer.picked} />

      <Rect x={220} y={4} width={114} height={230} rx={23} fill={computer.edge} />
      <Rect x={223.5} y={7.5} width={107} height={223} rx={19.5} fill="#0b0b0c" />
      <Rect x={263} y={13} width={28} height={8} rx={4} fill="#000000" />
      <Circle cx={239} cy={35} r={7.5} fill="rgba(255, 255, 255, 0.16)" />
      <Path
        d="M236.5 32.5l5 5M241.5 32.5l-5 5"
        stroke="#ffffff"
        strokeWidth={1.2}
        strokeLinecap="round"
      />
      <G transform="rotate(-6 277 122)" opacity={0.92}>
        <QrCode x={277} y={122} size={44} />
      </G>
      <Path
        d="M242 101v-7a7 7 0 0 1 7-7h7M298 87h7a7 7 0 0 1 7 7v7M312 143v7a7 7 0 0 1-7 7h-7M256 157h-7a7 7 0 0 1-7-7v-7"
        fill="none"
        stroke="#ffffff"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Rect x={259} y={223} width={36} height={2.5} rx={1.25} fill="rgba(255, 255, 255, 0.6)" />
    </Svg>
  )
}

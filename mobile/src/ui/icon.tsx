// One file an icon: an import from the package itself would put all of its icons into the app.
import AlertSquareIcon from '@hugeicons/core-free-icons/AlertSquareIcon'
import ArrowDown01Icon from '@hugeicons/core-free-icons/ArrowDown01Icon'
import ArrowDown02Icon from '@hugeicons/core-free-icons/ArrowDown02Icon'
import ArrowLeft02Icon from '@hugeicons/core-free-icons/ArrowLeft02Icon'
import ArrowRight02Icon from '@hugeicons/core-free-icons/ArrowRight02Icon'
import ArrowUp02Icon from '@hugeicons/core-free-icons/ArrowUp02Icon'
import Cancel01Icon from '@hugeicons/core-free-icons/Cancel01Icon'
import CancelCircleIcon from '@hugeicons/core-free-icons/CancelCircleIcon'
import CaptionsIcon from '@hugeicons/core-free-icons/CaptionsIcon'
import CaptionsOffIcon from '@hugeicons/core-free-icons/CaptionsOffIcon'
import CheckmarkCircle02Icon from '@hugeicons/core-free-icons/CheckmarkCircle02Icon'
import CircleIcon from '@hugeicons/core-free-icons/CircleIcon'
import ComputerTerminal01Icon from '@hugeicons/core-free-icons/ComputerTerminal01Icon'
import EllipsisIcon from '@hugeicons/core-free-icons/EllipsisIcon'
import FileTextIcon from '@hugeicons/core-free-icons/FileTextIcon'
import Folder01Icon from '@hugeicons/core-free-icons/Folder01Icon'
import FullSignalIcon from '@hugeicons/core-free-icons/FullSignalIcon'
import LoaderCircleIcon from '@hugeicons/core-free-icons/LoaderCircleIcon'
import PlayIcon from '@hugeicons/core-free-icons/PlayIcon'
import PlusSignIcon from '@hugeicons/core-free-icons/PlusSignIcon'
import Progress03Icon from '@hugeicons/core-free-icons/Progress03Icon'
import QrCodeScanIcon from '@hugeicons/core-free-icons/QrCodeScanIcon'
import SquarePenIcon from '@hugeicons/core-free-icons/SquarePenIcon'
import StopIcon from '@hugeicons/core-free-icons/StopIcon'
import Tick02Icon from '@hugeicons/core-free-icons/Tick02Icon'
import UndoIcon from '@hugeicons/core-free-icons/UndoIcon'
import WorkflowCircle05Icon from '@hugeicons/core-free-icons/WorkflowCircle05Icon'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native'

/**
 * The bars of a priority, which the icon has from the tallest to the shortest.
 * Those it lacks are faint, so that a level reads without its label.
 */
const bars = (lacking: number): IconSvgElement =>
  FullSignalIcon.map(([tag, shape], index) => [
    tag,
    index < lacking ? { ...shape, opacity: 0.3 } : shape,
  ])

/** Hugeicons' free icons, those the desktop has for the same things. */
const ICONS = {
  plus: PlusSignIcon,
  'arrow-up': ArrowUp02Icon,
  'arrow-down': ArrowDown02Icon,
  'arrow-left': ArrowLeft02Icon,
  'arrow-right': ArrowRight02Icon,
  x: Cancel01Icon,
  'git-branch': WorkflowCircle05Icon,
  folder: Folder01Icon,
  'square-terminal': ComputerTerminal01Icon,
  'loader-circle': LoaderCircleIcon,
  // Their own keyboard has a cable, and looks like a robot's face at this size.
  keyboard: CaptionsIcon,
  'keyboard-off': CaptionsOffIcon,
  'scan-qr-code': QrCodeScanIcon,
  play: PlayIcon,
  square: StopIcon,
  check: Tick02Icon,
  'chevron-down': ArrowDown01Icon,
  'square-pen': SquarePenIcon,
  'file-text': FileTextIcon,
  'rotate-ccw': UndoIcon,
  'signal-high': bars(0),
  'signal-medium': bars(1),
  'signal-low': bars(2),
  'square-alert': AlertSquareIcon,
  ellipsis: EllipsisIcon,
  circle: CircleIcon,
  // Its half disc is only filled: a line around it as well would reach the ring.
  'circle-half': Progress03Icon.map(([tag, shape]) => [
    tag,
    'stroke' in shape ? shape : { ...shape, strokeOpacity: 0 },
  ]),
  'circle-check': CheckmarkCircle02Icon,
  'circle-x': CancelCircleIcon,
} satisfies Record<string, IconSvgElement>

export type IconName = keyof typeof ICONS

export function Icon({
  name,
  size = 18,
  color,
  strokeWidth = 2,
  fill = 'none',
}: {
  name: IconName
  size?: number
  color: string
  strokeWidth?: number
  /** Fills the shape, as the start button's triangle. */
  fill?: string
}) {
  return (
    <HugeiconsIcon
      icon={ICONS[name]}
      size={size}
      color={color}
      strokeWidth={strokeWidth}
      fill={fill}
    />
  )
}

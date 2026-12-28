import {
  Airplane01Icon,
  Book03Icon,
  Brain03Icon,
  ChartColumnIcon,
  CodeXmlIcon,
  ComputerTerminal01Icon,
  CrossIcon,
  DollarCircleIcon,
  Dumbbell01Icon,
  EarthIcon,
  Edit03Icon,
  FavouriteIcon,
  FeatherIcon,
  FlaskConicalIcon,
  Flower01Icon,
  Folder01Icon,
  GraduationCapIcon,
  InternetIcon,
  Luggage02Icon,
  Music3Icon,
  NotebookTextIcon,
  PaletteIcon,
  PawPrintIcon,
  PencilRulerIcon,
  Plant03Icon,
  PopcornIcon,
  ScaleIcon,
  Stethoscope02Icon,
  WeightIcon,
  Wrench01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ProjectIcon, ProjectIconColor, ProjectIconName } from '../../shared/project-icons'
import { EMOJI_FONT } from '../lib/icon-choices'
import { cn } from '../lib/utils'
import { Icon } from './icon'

const ICONS: Record<ProjectIconName, IconSvgElement> = {
  folder: Folder01Icon,
  dollar: DollarCircleIcon,
  book: Book03Icon,
  graduation: GraduationCapIcon,
  pencil: Edit03Icon,
  feather: FeatherIcon,
  code: CodeXmlIcon,
  terminal: ComputerTerminal01Icon,
  music: Music3Icon,
  popcorn: PopcornIcon,
  design: PencilRulerIcon,
  palette: PaletteIcon,
  stethoscope: Stethoscope02Icon,
  medical: CrossIcon,
  flower: Flower01Icon,
  luggage: Luggage02Icon,
  chart: ChartColumnIcon,
  weight: WeightIcon,
  dumbbell: Dumbbell01Icon,
  notebook: NotebookTextIcon,
  scale: ScaleIcon,
  earth: EarthIcon,
  plane: Airplane01Icon,
  globe: InternetIcon,
  wrench: Wrench01Icon,
  paw: PawPrintIcon,
  flask: FlaskConicalIcon,
  brain: Brain03Icon,
  heart: FavouriteIcon,
  sprout: Plant03Icon,
}

/**
 * The class that draws each of the colors; none for the text's own. They are
 * important, as an item of a menu gives all it holds the color of its text
 * under the pointer.
 */
export const GLYPH_COLORS: Record<ProjectIconColor, string> = {
  default: '',
  red: 'text-red-500! dark:text-red-400!',
  orange: 'text-orange-500! dark:text-orange-400!',
  yellow: 'text-yellow-500! dark:text-yellow-400!',
  green: 'text-green-500! dark:text-green-400!',
  blue: 'text-blue-500! dark:text-blue-400!',
  purple: 'text-violet-500! dark:text-violet-400!',
  pink: 'text-pink-500! dark:text-pink-400!',
}

/** How large emoji are drawn in a square of 16, where the other icons have some room around them too. */
const EMOJI_SIZE = 13

/** What `emojiDrop` measured, once it did. */
let drop: number | undefined

/**
 * How far below the middle of an emoji its baseline is, for each pixel of
 * its size: each system's font has its emoji higher or lower on it.
 */
function emojiDrop(): number {
  if (drop === undefined) {
    const context = document.createElement('canvas').getContext('2d')!
    context.font = `100px ${EMOJI_FONT}`
    const { actualBoundingBoxAscent, actualBoundingBoxDescent } = context.measureText('😀')
    drop = (actualBoundingBoxAscent - actualBoundingBoxDescent) / 200
  }
  return drop
}

/**
 * The icon a project shows by, wherever it does: the one picked for it, or a
 * folder. In the text's own color, it is as `className` dims it; a color of
 * its own, or an emoji, stays as it is.
 */
export function ProjectGlyph({
  icon,
  className,
}: {
  icon: ProjectIcon | null
  className?: string
}) {
  if (icon?.kind === 'emoji') {
    return (
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className={cn(
          'size-4 shrink-0 overflow-visible fill-foreground select-none',
          className,
          'opacity-100',
        )}
        data-project-glyph={icon.emoji}
      >
        <text
          x={8}
          y={8 + EMOJI_SIZE * emojiDrop()}
          textAnchor="middle"
          fontFamily={EMOJI_FONT}
          fontSize={EMOJI_SIZE}
        >
          {icon.emoji}
        </text>
      </svg>
    )
  }
  const { name, color } = icon ?? { name: 'folder', color: 'default' }
  return (
    <Icon
      icon={ICONS[name]}
      aria-hidden
      className={cn(
        'size-4 shrink-0',
        className,
        color !== 'default' && ['opacity-100 **:text-inherit!', GLYPH_COLORS[color]],
      )}
      data-project-glyph={name}
    />
  )
}

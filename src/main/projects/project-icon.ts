import { z } from 'zod'
import {
  isEmoji,
  PROJECT_ICON_COLORS,
  PROJECT_ICONS,
  type ProjectIcon,
} from '../../shared/project-icons'

/** A project's icon, as the window picks it, as it is saved, and as another computer lists it. */
export const projectIcon = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('icon'),
    name: z.enum(PROJECT_ICONS),
    color: z.enum(PROJECT_ICON_COLORS),
  }),
  z.object({ kind: z.literal('emoji'), emoji: z.string().refine(isEmoji) }),
]) satisfies z.ZodType<ProjectIcon>

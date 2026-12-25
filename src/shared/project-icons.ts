/** The icons Hoot has for projects, in the order they are offered. The first is a new project's. */
export const PROJECT_ICONS = [
  'folder',
  'dollar',
  'book',
  'graduation',
  'pencil',
  'feather',
  'code',
  'terminal',
  'music',
  'popcorn',
  'design',
  'palette',
  'stethoscope',
  'medical',
  'flower',
  'luggage',
  'chart',
  'weight',
  'dumbbell',
  'notebook',
  'scale',
  'earth',
  'plane',
  'globe',
  'wrench',
  'paw',
  'flask',
  'brain',
  'heart',
  'sprout',
] as const

/** The colors those come in, in the order they are offered: the text's own, then the others. */
export const PROJECT_ICON_COLORS = [
  'default',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
] as const

export type ProjectIconName = (typeof PROJECT_ICONS)[number]
export type ProjectIconColor = (typeof PROJECT_ICON_COLORS)[number]

/** What the user picked to show a project by: one of Hoot's icons in a color, or an emoji. */
export type ProjectIcon =
  | { kind: 'icon'; name: ProjectIconName; color: ProjectIconColor }
  | { kind: 'emoji'; emoji: string }

/** Whether a text is one emoji, of those the Unicode of this Hoot has. */
export function isEmoji(text: string): boolean {
  return /^\p{RGI_Emoji}$/v.test(text)
}

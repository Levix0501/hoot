/**
 * Text and icons in a color, mixed to read well: darker than the color on a
 * light background, lighter on a dark one. shadcn has a field for one of them,
 * `destructive`; the others are Tailwind's own colors (see index.css).
 */
export const TEXT_COLORS = {
  blue: 'text-[color-mix(in_srgb,var(--color-blue-500)_70%,contrast-color(var(--background)))]',
  emerald:
    'text-[color-mix(in_srgb,var(--color-emerald-500)_65%,contrast-color(var(--background)))]',
  amber: 'text-[color-mix(in_srgb,var(--color-amber-500)_65%,contrast-color(var(--background)))]',
  violet: 'text-[color-mix(in_srgb,var(--color-violet-500)_70%,contrast-color(var(--background)))]',
  destructive: 'text-[color-mix(in_srgb,var(--destructive)_75%,contrast-color(var(--background)))]',
} as const

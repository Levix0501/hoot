import { HugeiconsIcon, type HugeiconsIconProps } from '@hugeicons/react'

/**
 * One of Hugeicons' icons, in lines as wide as those of the components in
 * `ui`. A screen reader passes over it unless it has a label: what it is in
 * says what it stands for.
 */
export function Icon(props: HugeiconsIconProps) {
  return (
    <HugeiconsIcon
      strokeWidth={2}
      aria-hidden={props['aria-label'] === undefined ? true : undefined}
      {...props}
    />
  )
}

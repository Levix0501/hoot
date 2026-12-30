/**
 * The types of callouts: the alerts that GitHub supports, so that callouts
 * survive Markdown.
 */
export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const

export type CalloutType = (typeof CALLOUT_TYPES)[number]

export function isCalloutType(value: unknown): value is CalloutType {
  return CALLOUT_TYPES.includes(value as CalloutType)
}

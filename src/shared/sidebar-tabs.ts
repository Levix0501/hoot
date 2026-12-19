/**
 * What the sidebar shows beside its column of projects, below the rows above
 * it: the rows of the project chosen in the column, the chats or the issues.
 */
export const SIDEBAR_TABS = ['projects', 'chats', 'issues'] as const

export type SidebarTab = (typeof SIDEBAR_TABS)[number]

export function isSidebarTab(value: unknown): value is SidebarTab {
  return typeof value === 'string' && (SIDEBAR_TABS as readonly string[]).includes(value)
}

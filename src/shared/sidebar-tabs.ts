/**
 * What the sidebar shows between its rows above and below: the rows of the
 * project chosen among the tabs, or the chats.
 */
export const SIDEBAR_TABS = ['projects', 'chats'] as const

export type SidebarTab = (typeof SIDEBAR_TABS)[number]

export function isSidebarTab(value: unknown): value is SidebarTab {
  return typeof value === 'string' && (SIDEBAR_TABS as readonly string[]).includes(value)
}

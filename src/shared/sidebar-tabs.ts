/**
 * The tabs of the sidebar, each of which takes its whole height below the
 * rows above them: the projects, the chats and the open issues.
 */
export const SIDEBAR_TABS = ['projects', 'chats', 'issues'] as const

export type SidebarTab = (typeof SIDEBAR_TABS)[number]

export function isSidebarTab(value: unknown): value is SidebarTab {
  return typeof value === 'string' && (SIDEBAR_TABS as readonly string[]).includes(value)
}

/**
 * The groups of the sidebar that their titles expand and collapse: the
 * projects, the chats and the open issues.
 */
export const SIDEBAR_GROUPS = ['projects', 'chats', 'issues'] as const

export type SidebarGroupId = (typeof SIDEBAR_GROUPS)[number]

export function isSidebarGroup(value: unknown): value is SidebarGroupId {
  return typeof value === 'string' && (SIDEBAR_GROUPS as readonly string[]).includes(value)
}

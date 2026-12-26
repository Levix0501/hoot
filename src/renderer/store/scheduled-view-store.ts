import { create } from 'zustand'

/**
 * Which scheduled task each project's Scheduled page shows, by its id and
 * the project's root; `undefined` while the page lists them.
 */
export const useScheduledView = create<{
  shown: Readonly<Record<string, number | undefined>>
}>()(() => ({ shown: {} }))

/** Shows a scheduled task on a project's Scheduled page, or for `undefined`, their list. */
export function showScheduledTask(root: string, taskId: number | undefined): void {
  useScheduledView.setState(({ shown }) => ({ shown: { ...shown, [root]: taskId } }))
}

import { create } from 'zustand'

/** Which scheduled task the Scheduled pages show, by its id; `undefined` while they list them. */
export const useScheduledView = create<{ shown: number | undefined }>()(() => ({
  shown: undefined,
}))

/** Shows a scheduled task on the Scheduled pages, or for `undefined`, their list. */
export function showScheduledTask(taskId: number | undefined): void {
  useScheduledView.setState({ shown: taskId })
}

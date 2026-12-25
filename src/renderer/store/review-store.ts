import { create } from 'zustand'
import { useAppStore } from './app-store'
import { samePage } from './page-history'

/**
 * The issue whose changes show over the main area (see `ChangesPanel`), as
 * its Review opened them, on the Tasks page or in the sidebar; `null` for
 * none.
 */
export const useReview = create<{ issueId: number | null }>()(() => ({ issueId: null }))

/**
 * Shows the changes of the issue `issueId` over the main area, in place of an
 * issue's panel there, or with `null`, none.
 */
export function showChanges(issueId: number | null): void {
  useReview.setState({ issueId })
  if (issueId !== null) useAppStore.getState().setWorkPanelIssue(null)
}

// They, and an issue's panel, are of the page they were opened over: another
// page shown in its place closes them.
useAppStore.subscribe((state, previous) => {
  if (samePage(state.currentPage, previous.currentPage)) return
  if (useReview.getState().issueId !== null) showChanges(null)
  if (state.workPanelIssueId !== null) state.setWorkPanelIssue(null)
})

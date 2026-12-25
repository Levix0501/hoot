import './tasks.css'
import { SquarePenIcon } from 'lucide-react'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { showChanges } from '../../store/review-store'
import type { WorkItem } from '../../store/work-items'
import { BUTTON_CLASS } from '../navigation-button'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { AutoStartMenu } from './auto-start-menu'
import { WorkList } from './work-list'

/** Opens an issue's panel over the page, in place of changes shown there. */
const openPanel = (issueId: number) => {
  showChanges(null)
  useAppStore.getState().setWorkPanelIssue(issueId)
}

/** Shows an issue's changes over the page, from its row's Review or its menu's. */
const openReview = (item: WorkItem) => showChanges(item.issue.id)

/**
 * What the Tasks page has at the end of its row of tabs: what sets how many
 * issues the queue starts by itself (see `AutoStartMenu`), and what opens the
 * page a new task is written on, beside it among the project's tabs.
 */
export function TasksButtons() {
  const t = useMessages()
  const showNewTask = useAppStore((state) => state.showNewTask)
  return (
    <>
      <AutoStartMenu />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn('shrink-0', BUTTON_CLASS)}
              onClick={() => showNewTask()}
              aria-label={t.tasks.newTask}
              data-testid="tasks-new-task"
            />
          }
        >
          <SquarePenIcon />
        </TooltipTrigger>
        <TooltipContent side="bottom">{t.tasks.newTask}</TooltipContent>
      </Tooltip>
    </>
  )
}

/**
 * The Tasks page of a project, by its root: the list of its issues (see
 * `WorkList`). A click on an issue's row opens the issue's panel over the
 * main area (see `WorkPanel`), Review on its row or in its menu its changes
 * (see `ChangesPanel`), as the sidebar's Review does; one shows at a time.
 */
export function TasksPage({ root }: { root: string }) {
  const projectId = useAppStore(
    (state) => state.projects.find((project) => project.root === root)?.id ?? null,
  )
  const showNewTask = useAppStore((state) => state.showNewTask)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
      data-testid="tasks-page"
    >
      <WorkList
        projectId={projectId}
        onOpen={openPanel}
        onReview={openReview}
        onWrite={showNewTask}
      />
    </div>
  )
}

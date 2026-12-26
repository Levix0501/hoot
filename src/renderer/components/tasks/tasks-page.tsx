import './tasks.css'
import { useEffect } from 'react'
import { showBesideTasks, shownBeside, useTasksView } from '../../store/tasks-view-store'
import { useIssueProjects } from '../issues/use-issue-projects'
import { focusNewTask, NewTaskForm } from './new-task-form'
import { TaskDetail } from './task-detail'
import { useWork, WorkList } from './work-list'

/**
 * The Tasks page of a project, by its root: the list of the issues of all
 * projects (see `WorkList`), and beside it the issue picked there, with its
 * agent's terminal (see `TaskDetail`), or the form a new one is written in,
 * for that project unless another is picked (see `NewTaskForm`). Until either
 * is picked, the first issue shows that is not completed. The keyboard goes
 * to what shows beside the list while the page's pane is the focused one
 * (`focused`). Where the page is narrow, the list is over what shows beside
 * it otherwise.
 */
export function TasksPage({ root, focused }: { root: string; focused: boolean }) {
  const projectId = useIssueProjects().find((project) => project.root === root)?.id ?? null
  const { sections, listed } = useWork()
  const picked = useTasksView((state) => state.shown)
  const shown = listed || picked === 'new' ? shownBeside(sections, picked) : null
  // What shows without having been picked stays, whatever leads the list later.
  useEffect(() => {
    if (shown !== null && shown !== picked) showBesideTasks(shown)
  }, [shown, picked])

  // Another page takes its place once the project is gone.
  if (projectId === null) return null
  const item = Object.values(sections)
    .flat()
    .find(({ issue }) => issue.id === shown)
  return (
    <div
      className="@container/tasks flex min-h-0 flex-1 flex-col bg-background text-foreground"
      data-testid="tasks-page"
    >
      <div className="flex min-h-0 flex-1 @max-[48rem]/tasks:flex-col">
        <WorkList
          sections={sections}
          shown={shown}
          onPick={showBesideTasks}
          onWrite={() => {
            showBesideTasks('new')
            focusNewTask()
          }}
        />
        {shown === 'new' ? (
          <NewTaskForm pageId={projectId} root={root} focused={focused} />
        ) : (
          item !== undefined && <TaskDetail key={item.issue.id} item={item} focused={focused} />
        )}
      </div>
    </div>
  )
}

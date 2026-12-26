import { useEffect, useMemo, useState } from 'react'
import { isRemotePath } from '../../../shared/remote'
import type { ScheduledTask } from '../../../shared/scheduled-tasks'
import { sameComputer } from '../../lib/issue-projects'
import { useScheduledStore } from '../../store/scheduled-store'
import { showScheduledTask, useScheduledView } from '../../store/scheduled-view-store'
import { useIssueProjects } from '../issues/use-issue-projects'
import type { ScheduledListing } from './scheduled-header'
import { ScheduledList } from './scheduled-list'
import {
  DeleteScheduledTaskDialog,
  ScheduledTaskDialog,
  type ScheduledTaskFormTarget,
} from './scheduled-task-dialogs'
import { ScheduledTaskPage } from './scheduled-task-page'

/**
 * The Scheduled page of a project, by its root: the scheduled tasks of the
 * project, with those of its computer made without a project, which no other
 * page shows; or the one of them picked (see `ScheduledTaskPage`).
 */
export function ScheduledPage({ root }: { root: string }) {
  const projectId = useIssueProjects().find((project) => project.root === root)?.id ?? null
  const allTasks = useScheduledStore((state) => state.tasks)
  const loadTasks = useScheduledStore((state) => state.loadTasks)
  const shownId = useScheduledView((state) => state.shown[root])
  const [listing, setListing] = useState<ScheduledListing>({
    status: null,
    query: '',
    order: 'next-run',
  })
  const [form, setForm] = useState<ScheduledTaskFormTarget | null>(null)
  const [deleting, setDeleting] = useState<ScheduledTask | null>(null)
  /** The task whose own page showed last, by its id. */
  const [last, setLast] = useState<number | null>(null)

  useEffect(() => {
    void loadTasks()
  }, [loadTasks])

  const tasks = useMemo(
    () =>
      allTasks.filter(
        (task) =>
          projectId !== null &&
          (task.projectId === projectId || task.projectId === null) &&
          sameComputer(task.id, projectId),
      ),
    [allTasks, projectId],
  )
  const shown = tasks.find((task) => task.id === shownId)
  if (shown !== undefined && shown.id !== last) setLast(shown.id)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
      data-testid="scheduled-page"
    >
      {shown !== undefined ? (
        <ScheduledTaskPage
          key={shown.id}
          task={shown}
          onBack={() => showScheduledTask(root, undefined)}
          onEdit={(field) => setForm({ kind: 'edit', task: shown, field })}
          onDelete={() => setDeleting(shown)}
        />
      ) : (
        <ScheduledList
          tasks={tasks}
          listing={listing}
          onList={setListing}
          returnedId={last}
          here={!isRemotePath(root)}
          onNew={() => setForm({ kind: 'new', projectId })}
          onOpen={(task) => showScheduledTask(root, task.id)}
          onEdit={(task) => setForm({ kind: 'edit', task, field: 'name' })}
          onDelete={setDeleting}
        />
      )}
      <ScheduledTaskDialog target={form} onClose={() => setForm(null)} />
      <DeleteScheduledTaskDialog task={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}

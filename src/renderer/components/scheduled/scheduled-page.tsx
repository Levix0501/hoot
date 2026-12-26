import { useEffect, useState } from 'react'
import type { ScheduledTask } from '../../../shared/scheduled-tasks'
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
 * The Scheduled page of a project, by its root: the scheduled tasks of all
 * projects, or the one of them picked (see `ScheduledTaskPage`). A new one is
 * for that project unless another is picked.
 */
export function ScheduledPage({ root }: { root: string }) {
  const projectId = useIssueProjects().find((project) => project.root === root)?.id ?? null
  const tasks = useScheduledStore((state) => state.tasks)
  const loadTasks = useScheduledStore((state) => state.loadTasks)
  const shownId = useScheduledView((state) => state.shown)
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
          onBack={() => showScheduledTask(undefined)}
          onEdit={(field) => setForm({ kind: 'edit', task: shown, field })}
          onDelete={() => setDeleting(shown)}
        />
      ) : (
        <ScheduledList
          tasks={tasks}
          listing={listing}
          onList={setListing}
          returnedId={last}
          onNew={() => setForm({ kind: 'new', projectId })}
          onOpen={(task) => showScheduledTask(task.id)}
          onEdit={(task) => setForm({ kind: 'edit', task, field: 'name' })}
          onDelete={setDeleting}
        />
      )}
      <ScheduledTaskDialog target={form} onClose={() => setForm(null)} />
      <DeleteScheduledTaskDialog task={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}

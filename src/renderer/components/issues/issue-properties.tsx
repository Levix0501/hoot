import { useMemo } from 'react'
import type { Issue } from '../../../shared/issues'
import { issuePlace, projectLabel, projectsOfIssueComputer } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { ProjectGlyph } from '../project-glyph'
import { Button } from '../ui/button'
import { PriorityIcon, StatusIcon } from './issue-icons'
import { PriorityPicker, ProjectPicker, StatusPicker } from './property-picker'
import { useComputers, useIssueProjects } from './use-issue-projects'

/**
 * The buttons of the properties: a row of them under the title on a narrow
 * page, a column beside it on a wide one, as in Linear.
 */
const PROPERTY_BUTTON =
  'justify-start @max-2xl/issue:rounded-full @max-2xl/issue:border-border @2xl/issue:w-full'

/**
 * An issue's status, priority and project, each a button that opens its
 * picker. The status and priority pickers also open with S and P, through
 * `open` and `onOpenChange`.
 */
export function IssueProperties({
  issue,
  statusOpen,
  onStatusOpenChange,
  priorityOpen,
  onPriorityOpenChange,
  className,
}: {
  issue: Issue
  statusOpen: boolean
  onStatusOpenChange(open: boolean): void
  priorityOpen: boolean
  onPriorityOpenChange(open: boolean): void
  className?: string
}) {
  const t = useMessages()
  const updateIssue = useAppStore((state) => state.updateIssue)
  const projects = useIssueProjects()
  const computers = useComputers()
  const project = projects.find((candidate) => candidate.id === issue.projectId)
  // Another computer's issue says which computer it is on, also without a project.
  const place = issuePlace(issue, projects, computers)
  const choices = useMemo(() => projectsOfIssueComputer(projects, issue.id), [projects, issue.id])
  return (
    <section
      aria-label={t.issues.properties}
      className={cn(
        'flex flex-wrap items-center gap-1.5 @2xl/issue:flex-col @2xl/issue:items-stretch @2xl/issue:gap-0.5',
        className,
      )}
      data-testid="issue-properties"
    >
      <h2 className="hidden px-2.5 pb-1.5 text-xs font-medium text-muted-foreground @2xl/issue:block">
        {t.issues.properties}
      </h2>
      <StatusPicker
        value={issue.status}
        onChange={(status) => updateIssue(issue.id, { status })}
        open={statusOpen}
        onOpenChange={onStatusOpenChange}
        triggerProps={{
          render: (
            <Button
              variant="ghost"
              size="sm"
              className={PROPERTY_BUTTON}
              aria-label={t.issues.statusIs(t.issues.statuses[issue.status])}
              data-testid="issue-status"
              data-status={issue.status}
            />
          ),
        }}
      >
        <StatusIcon status={issue.status} />
        <span className="flex-1 text-left">{t.issues.statuses[issue.status]}</span>
      </StatusPicker>
      <PriorityPicker
        value={issue.priority}
        onChange={(priority) => updateIssue(issue.id, { priority })}
        open={priorityOpen}
        onOpenChange={onPriorityOpenChange}
        triggerProps={{
          render: (
            <Button
              variant="ghost"
              size="sm"
              className={PROPERTY_BUTTON}
              aria-label={t.issues.priorityIs(t.issues.priorities[issue.priority])}
              data-testid="issue-priority"
              data-priority={issue.priority}
            />
          ),
        }}
      >
        <PriorityIcon priority={issue.priority} />
        <span className={cn('flex-1 text-left', issue.priority === 0 && 'text-muted-foreground')}>
          {issue.priority === 0 ? t.issues.setPriority : t.issues.priorities[issue.priority]}
        </span>
      </PriorityPicker>
      <ProjectPicker
        projects={choices}
        withComputers={false}
        value={issue.projectId}
        onChange={(projectId) => updateIssue(issue.id, { projectId })}
        triggerProps={{
          render: (
            <Button
              variant="ghost"
              size="sm"
              className={PROPERTY_BUTTON}
              aria-label={t.common.projectIs(project ? projectLabel(project) : t.common.noProject)}
              data-testid="issue-project"
              data-project-id={issue.projectId ?? undefined}
            />
          ),
        }}
      >
        <ProjectGlyph icon={project?.icon ?? null} className="size-3.5 text-muted-foreground" />
        <span
          className={cn('min-w-0 flex-1 truncate text-left', !project && 'text-muted-foreground')}
          data-path={project ? '' : undefined}
          data-testid="issue-project-name"
        >
          {place ?? t.issues.addToProject}
        </span>
      </ProjectPicker>
    </section>
  )
}

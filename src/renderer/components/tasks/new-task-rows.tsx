import { WorkflowCircle05Icon } from '@hugeicons/core-free-icons'
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { ISSUE_BRANCH_MAX_LENGTH, typedIssueBranch } from '../../../shared/issue-worktrees'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useNewTask } from '../../store/new-task-store'
import { draftProject, type TaskDraft } from '../../store/task-draft'
import { Icon } from '../icon'
import { PriorityIcon } from '../issues/issue-icons'
import { PriorityPicker } from '../issues/property-picker'
import { TitleField } from '../issues/title-field'
import { ProjectGlyph } from '../project-glyph'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { reducedMotion } from './fly'
import { isEnter, ProjectPicker } from './project-picker'

/**
 * A row of the New task form's column, on a `Button`: its icon and its text
 * are right over those of the menu it opens, which is as wide as it is.
 */
export const ROW = 'h-8 w-full justify-start gap-2 px-[9px] text-[0.8125rem] font-normal'

/** A row that opens a picker, with the chevron `ComboboxTrigger` puts last at its end. */
const PICKER_ROW = cn(
  ROW,
  '[&>svg:last-child]:ml-auto [&>svg:last-child]:size-3.5 [&>svg:last-child]:opacity-50',
)

/** A row's part of the draft on the page of the project `pageId`. */
interface RowProps {
  pageId: number
  draft: TaskDraft
}

/** Wipes in what an agent filled `field` in with, `named`, as it comes; not where motion is reduced. */
function useReveal(field: RefObject<HTMLElement | null>, named: string): void {
  const shown = useRef(named)
  useLayoutEffect(() => {
    if (shown.current === named) return
    shown.current = named
    if (named === '' || reducedMotion()) return
    field.current?.animate(
      { clipPath: ['inset(0 100% 0 0)', 'inset(0 0 0 0)'] },
      { duration: 420, easing: 'cubic-bezier(0.3, 0, 0, 1)' },
    )
  }, [field, named])
}

/**
 * A field an agent can fill in. While one is to (`pending`), what it has
 * pulses, or in a blank one, bars in place of what is to come.
 */
function NameField({
  pending,
  blank,
  bars,
  children,
}: {
  pending: boolean
  blank: boolean
  /** The classes of the bars' widths, a bar for each line the field has room for. */
  bars: readonly string[]
  children: ReactNode
}) {
  return (
    <div className="relative min-w-0 flex-1" aria-busy={pending}>
      <div className={cn(pending && !blank && 'animate-pulse motion-reduce:animate-none')}>
        {children}
      </div>
      {pending && blank && (
        <div className="pointer-events-none absolute inset-0 grid auto-rows-fr items-center">
          {bars.map((width) => (
            <Skeleton key={width} className={cn('h-[72%] motion-reduce:animate-none', width)} />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The task's title, in as many lines as it takes, with room for two, which
 * most titles an agent gives fill. Enter calls `onEnter`.
 */
export function TaskTitle({
  pageId,
  draft,
  field,
  onEnter,
}: RowProps & { field: RefObject<HTMLTextAreaElement | null>; onEnter(): void }) {
  const t = useMessages()
  const edit = useNewTask((state) => state.edit)
  const pending = useNewTask((state) => state.naming[pageId]?.title === true)
  useReveal(field, draft.named.title)
  return (
    <div className="flex px-2.5">
      <NameField pending={pending} blank={draft.title === ''} bars={['w-full', 'w-3/5']}>
        <TitleField
          ref={field}
          value={draft.title}
          onChange={(title) => edit(pageId, { title })}
          onEnter={onEnter}
          placeholder={pending ? '' : t.common.title}
          aria-label={t.common.title}
          className="min-h-14 text-[1.0625rem]/7 font-semibold md:text-[1.0625rem]/7"
          data-user-text=""
          data-testid="new-task-title"
        />
      </NameField>
    </div>
  )
}

/**
 * The branch the task's worktree is made on, which Hoot names where it is
 * left blank. `refused` shows that Git does not take the one typed, which
 * `onTyping` tells the page to wait with while it is typed. Enter calls
 * `onEnter`.
 */
export function BranchRow({
  pageId,
  draft,
  field,
  refused,
  onTyping,
  onEnter,
}: RowProps & {
  field: RefObject<HTMLInputElement | null>
  /** The id of what says that the branch is refused, once it is. */
  refused: string | undefined
  onTyping(typing: boolean): void
  onEnter(): void
}) {
  const t = useMessages()
  const edit = useNewTask((state) => state.edit)
  const pending = useNewTask((state) => state.naming[pageId]?.branch === true)
  useReveal(field, draft.named.branch)
  return (
    <label className="flex h-8 cursor-text items-center gap-2 rounded-lg px-2.5 text-[0.8125rem] text-muted-foreground transition-colors hover:bg-muted dark:hover:bg-muted/50">
      <Icon icon={WorkflowCircle05Icon} aria-hidden className="size-4 shrink-0" />
      <NameField pending={pending} blank={draft.branch === ''} bars={['w-2/5']}>
        <input
          ref={field}
          value={draft.branch}
          maxLength={ISSUE_BRANCH_MAX_LENGTH}
          onChange={(event) => {
            onTyping(true)
            edit(pageId, { branch: event.target.value })
          }}
          onBlur={() => {
            onTyping(false)
            edit(pageId, { branch: typedIssueBranch(draft.branch) })
          }}
          onKeyDown={(event) => {
            if (!isEnter(event)) return
            event.preventDefault()
            onEnter()
          }}
          placeholder={pending ? '' : t.tasks.branch}
          aria-label={t.tasks.branch}
          aria-invalid={refused !== undefined || undefined}
          aria-describedby={refused}
          autoComplete="off"
          spellCheck={false}
          className="block h-5 w-full min-w-0 bg-transparent text-ellipsis outline-none placeholder:text-muted-foreground not-placeholder-shown:font-mono not-placeholder-shown:text-foreground aria-invalid:text-destructive"
          data-user-text=""
          data-testid="new-task-branch"
        />
      </NameField>
    </label>
  )
}

/**
 * The project of the task on the page of the project `pageId`, whose root is
 * `root`: that one, unless it is another computer's, until another is picked.
 * One added from here is picked too, with the page shown again.
 */
export function ProjectRow({
  pageId,
  root,
  draft,
  field,
}: RowProps & { root: string; field: RefObject<HTMLButtonElement | null> }) {
  const t = useMessages()
  const project = useAppStore((state) => draftProject(pageId, draft, state.projects))
  const pick = (projectId: number) =>
    useNewTask.getState().edit(pageId, { projectId: projectId === pageId ? null : projectId })
  const add = async () => {
    await useAppStore.getState().addProject()
    const { projects, sidebarProject, showProjectPage } = useAppStore.getState()
    // The window has gone to the project added, or to the one that was there already.
    const added = projects.find((candidate) => candidate.root === sidebarProject)
    if (added === undefined || added.id === pageId) return
    pick(added.id)
    showProjectPage(root, 'tasks')
  }
  return (
    <ProjectPicker
      projectId={project?.id ?? null}
      onChange={pick}
      onAdd={() => void add()}
      trigger={
        <Button
          ref={field}
          variant="ghost"
          className={cn(PICKER_ROW, project === null && 'text-muted-foreground')}
          aria-label={t.common.projectIs(project?.name ?? t.common.noProject)}
          data-testid="new-task-project"
          data-project={project?.id ?? ''}
        />
      }
    >
      <ProjectGlyph icon={project?.icon ?? null} className="size-4 text-muted-foreground" />
      <span className="truncate" data-user-text={project === null ? undefined : ''}>
        {project?.name ?? t.common.project}
      </span>
    </ProjectPicker>
  )
}

/** The task's priority, picked or filled in by an agent. */
export function PriorityRow({ pageId, draft }: RowProps) {
  const t = useMessages()
  const edit = useNewTask((state) => state.edit)
  const pending = useNewTask((state) => state.naming[pageId]?.priority === true)
  const text = useRef<HTMLSpanElement>(null)
  const { priority, named } = draft
  useReveal(text, named.priority === 0 ? '' : String(named.priority))
  return (
    <PriorityPicker
      value={priority}
      onChange={(picked) => edit(pageId, { priority: picked })}
      triggerProps={{
        render: (
          <Button
            variant="ghost"
            className={cn(PICKER_ROW, priority === 0 && 'text-muted-foreground')}
            aria-label={t.issues.priorityIs(t.issues.priorities[priority])}
            aria-busy={pending}
            data-testid="new-task-priority"
            data-priority={priority}
          />
        ),
      }}
    >
      <PriorityIcon
        priority={priority}
        className={cn(pending && 'animate-pulse motion-reduce:animate-none')}
      />
      {pending && priority === 0 ? (
        <Skeleton className="h-3.5 w-14 motion-reduce:animate-none" />
      ) : (
        <span
          ref={text}
          className={cn('truncate', pending && 'animate-pulse motion-reduce:animate-none')}
        >
          {priority === 0 ? t.issues.priority : t.issues.priorities[priority]}
        </span>
      )}
    </PriorityPicker>
  )
}

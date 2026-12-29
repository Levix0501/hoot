import {
  createRef,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { isOnScrollbar } from '../../lib/scrollbars'
import { isSubmitKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { draftOn, useNewTask } from '../../store/new-task-store'
import { branchUsable, draftProject, type TaskDraft } from '../../store/task-draft'
import { foldWorkGroup } from '../../store/tasks-view-store'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { flyToRow } from './fly'
import { GenerateButton } from './generate-button'
import { BranchRow, PriorityRow, ProjectRow, TaskTitle } from './new-task-rows'
import { AssigneeRow, TaskActions } from './task-actions'

/** What needs doing, in the form shown. */
const body = createRef<DescriptionEditorHandle>()

/** Puts the keyboard in what needs doing in the form shown, at its end. */
export const focusNewTask = (): void => body.current?.focus('end')

/** Whether `target` is in what needs doing. */
const inBody = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[data-testid=new-task-body]') !== null

/** Whether an event is of the form itself: React hands on those of its open menus too. */
const isOwn = ({ currentTarget, target }: SyntheticEvent): boolean =>
  target instanceof Node && currentTarget.contains(target)

/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

interface NewTaskFormProps {
  /** The project whose Tasks page the form is on, by its id. */
  pageId: number
  /** That project's root. */
  root: string
}

/** What says that Git does not take the branch typed. */
const BRANCH_REFUSED = 'new-task-branch-refused'

/**
 * What the task goes by and goes to, in the column beside what needs doing,
 * or under it where the form is narrow: its title, the branch its worktree is
 * made on, its project and its priority, then what has an agent fill in all
 * of these but the project (`onGenerate`); and under them, with `children`,
 * its agent and what hands it on. Enter goes on from the title to the branch,
 * and from there to `onDone`. So that no button moves, a title of more than
 * two lines goes up, as far as there is room over it, and a branch that Git
 * does not take says so once it is left, in what is free under the last
 * button.
 */
function TaskSide({
  pageId,
  root,
  draft,
  title,
  branch,
  project,
  onGenerate,
  onDone,
  children,
}: {
  pageId: number
  root: string
  draft: TaskDraft
  title: RefObject<HTMLTextAreaElement | null>
  branch: RefObject<HTMLInputElement | null>
  project: RefObject<HTMLButtonElement | null>
  onGenerate(): void
  onDone(): void
  children: ReactNode
}) {
  const t = useMessages()
  const [typing, setTyping] = useState(false)
  const refused = !typing && !branchUsable(draft.branch)
  return (
    <aside
      // Its line is as long as the list's beside the form.
      className="w-74 shrink-0 overflow-y-auto border-l short-line pl-3.5 scrollbar-pr-3.5 fade-y-5 after:mt-7 @max-[44rem]/new-task:w-full @max-[44rem]/new-task:overflow-visible @max-[44rem]/new-task:border-t @max-[44rem]/new-task:border-l-0 @max-[44rem]/new-task:[border-image-source:none] @max-[44rem]/new-task:pt-4 @max-[44rem]/new-task:pr-3.5 @max-[44rem]/new-task:pb-10 @max-[44rem]/new-task:pl-11.5 @max-[44rem]/new-task:before:hidden @max-[44rem]/new-task:after:hidden"
      data-testid="new-task-side"
    >
      <div className="@max-[44rem]/new-task:max-w-80">
        <div className="flex min-h-[calc(var(--top)+--spacing(9))] flex-col justify-end @max-[44rem]/new-task:min-h-0">
          <TaskTitle
            pageId={pageId}
            draft={draft}
            field={title}
            onEnter={() => branch.current?.focus()}
          />
        </div>
        <div className="mt-3 flex flex-col gap-0.5">
          <BranchRow
            pageId={pageId}
            draft={draft}
            field={branch}
            refused={refused ? BRANCH_REFUSED : undefined}
            onTyping={setTyping}
            onEnter={onDone}
          />
          <ProjectRow pageId={pageId} root={root} draft={draft} field={project} />
          <PriorityRow pageId={pageId} draft={draft} />
          <GenerateButton pageId={pageId} onGenerate={onGenerate} />
        </div>
        <div className="relative mt-5 flex flex-col gap-2.5">
          {children}
          {refused && (
            <p
              id={BRANCH_REFUSED}
              className="absolute inset-x-2.5 top-full mt-2 text-xs text-destructive"
              data-testid={BRANCH_REFUSED}
            >
              {t.worktrees.invalidBranchName}
            </p>
          )}
        </div>
      </div>
    </aside>
  )
}

/**
 * The task being written on the Tasks page of the project `pageId`, whose
 * root is `root` (see `useNewTask`): what needs doing, with block handles in
 * the room on its left, and past one line, what the task goes by and goes to
 * (see `TaskSide`). Each scrolls by itself where it is long, so that the
 * other stays in view. The keyboard goes into it as it shows.
 *
 * Files dropped anywhere on the form, or pasted, go into what needs doing:
 * pictures and videos show there, and other files and folders are named by
 * their paths. ⌘ Enter (Ctrl+Enter on Windows and Linux) adds the task to the
 * queue, and with ⌥ (Alt), starts its agent, as the buttons do, or puts the
 * keyboard in what keeps it from that. Once queued, its title glides into its
 * row of the list, and the form is blank for the next one; started, the task
 * itself takes the form's place.
 */
function TaskForm({ pageId, root }: NewTaskFormProps) {
  const t = useMessages()
  const edit = useNewTask((state) => state.edit)
  const name = useNewTask((state) => state.name)
  const queue = useNewTask((state) => state.queue)
  const start = useNewTask((state) => state.start)
  const draft = useNewTask((state) => draftOn(state, pageId))
  // Handed on, the task stays as it is, whatever the editor hands on as it goes.
  const leaving = useNewTask((state) => state.leaving[pageId] !== undefined)
  // What the editor starts with, which it alone changes from there.
  const [written] = useState(draft.body)
  // Not before its pictures have their sizes: they would push down what is under them.
  const [shown, setShown] = useState(false)
  const title = useRef<HTMLTextAreaElement>(null)
  const branch = useRef<HTMLInputElement>(null)
  const project = useRef<HTMLButtonElement>(null)
  const queueButton = useRef<HTMLButtonElement>(null)
  const [dropping, setDropping] = useState(false)
  // Entering a child counts too, and leaving one; the drag left the form once they even out.
  const depth = useRef(0)

  /** Whether the task can be handed on, with what was typed a moment ago; the keyboard goes to what is missing. */
  const ready = (): boolean => {
    body.current?.flush()
    const now = draftOn(useNewTask.getState(), pageId)
    if (now.title.trim() === '') {
      title.current?.focus()
      return false
    }
    if (!branchUsable(now.branch)) {
      // Left first, as it then says that it is refused.
      branch.current?.blur()
      branch.current?.focus()
      return false
    }
    if (draftProject(pageId, now, useAppStore.getState().projects) === null) {
      project.current?.focus()
      return false
    }
    return true
  }
  const queueTask = () => {
    if (!ready()) return
    void queue(pageId, (issueId, commit) =>
      flyToRow(title.current, issueId, () => {
        foldWorkGroup('queued', false)
        commit()
      }),
    )
  }
  const startTask = () => {
    if (ready()) void start(pageId, root)
  }

  return (
    <div
      className="@container/new-task relative flex min-h-0 min-w-0 flex-1 flex-col"
      inert={leaving}
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return
        depth.current += 1
        setDropping(true)
      }}
      onDragOver={(event) => {
        if (carriesFiles(event)) event.preventDefault()
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDropping(false)
      }}
      // Before the editor, which would take the files it does not show as
      // text. It leaves alone a drop whose default is prevented, which still
      // reaches it, so that its drop cursor goes.
      onDropCapture={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        depth.current = 0
        setDropping(false)
        const { clientX: x, clientY: y } = event
        body.current?.addFiles(Array.from(event.dataTransfer.files), { x, y })
      }}
      onPasteCapture={(event) => {
        if (!isOwn(event)) return
        const files = Array.from(event.clipboardData.files)
        const inPlace = inBody(event.target)
        // Files copied in Finder or File Explorer. What is copied elsewhere,
        // such as cells of a sheet, can come as a picture beside its text.
        const copied = files.some((file) => api.pathForFile(file) !== '')
        if (!copied && (inPlace || event.clipboardData.getData('text/plain') !== '')) return
        if (body.current?.addFiles(files, inPlace ? 'caret' : undefined) !== true) return
        event.preventDefault()
        event.stopPropagation()
      }}
      // Before the fields, which would otherwise take it.
      onKeyDownCapture={(event) => {
        if (!isOwn(event) || !isSubmitKey(event, { allowAlt: true })) return
        event.preventDefault()
        event.stopPropagation()
        if (event.altKey) startTask()
        else queueTask()
      }}
      data-testid="new-task-form"
    >
      <section
        className={cn(
          'flex min-h-0 flex-1 [--top:clamp(1.5rem,6vh,3.5rem)] @max-[44rem]/new-task:flex-col @max-[44rem]/new-task:overflow-y-auto @max-[44rem]/new-task:[--top:1.25rem] @max-[44rem]/new-task:fade-y-4 @max-[44rem]/new-task:before:-mb-4 @max-[44rem]/new-task:after:-mt-4',
          !shown && 'opacity-0',
        )}
        aria-label={t.tasks.newTask}
        data-dragging={dropping || undefined}
        data-testid="new-task"
      >
        <div
          className="min-h-0 min-w-0 flex-1 cursor-text overflow-y-auto scrollbar-gutter-stable fade-y-5 before:mb-[calc(var(--top)-1.25rem)] after:mt-11 @max-[44rem]/new-task:min-h-40 @max-[44rem]/new-task:after:mt-1"
          // A press over or under what is written writes at its end.
          onMouseDown={(event) => {
            const { currentTarget: scroller, clientX, clientY } = event
            if (event.target !== scroller || isOnScrollbar(scroller, clientX, clientY)) return
            event.preventDefault()
            focusNewTask()
          }}
          data-testid="new-task-scroll"
        >
          <DescriptionEditor
            ref={body}
            markdown={written}
            onChange={(markdown) => {
              if (!leaving) edit(pageId, { body: markdown })
            }}
            onShown={() => setShown(true)}
            placeholder={t.tasks.whatNeedsDoing}
            ariaLabel={t.tasks.whatNeedsDoing}
            autoFocus
            blockHandle
            large
            // On this computer, whichever project the task is for.
            mediaPlaceId={null}
            className="mx-auto max-w-184 pr-10 pl-14"
            testId="new-task-body"
          />
        </div>
        <TaskSide
          pageId={pageId}
          root={root}
          draft={draft}
          title={title}
          branch={branch}
          project={project}
          onGenerate={() => {
            // With what was typed a moment ago.
            body.current?.flush()
            void name(pageId)
          }}
          onDone={() => {
            if (ready()) queueButton.current?.focus()
          }}
        >
          <AssigneeRow />
          <TaskActions
            pageId={pageId}
            onStart={startTask}
            onQueue={queueTask}
            queueButton={queueButton}
          />
        </TaskSide>
      </section>
      {dropping && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 ring-2 ring-ring/50 ring-inset"
        />
      )}
    </div>
  )
}

/**
 * The form a new task is written in, beside the list of the tasks: see
 * `TaskForm`. What is written there stays until it is handed on, whatever
 * shows meanwhile, on each project's page its own; then the form starts over.
 */
export function NewTaskForm(props: NewTaskFormProps) {
  const { pageId } = props
  const handedOn = useNewTask((state) => state.handedOn[pageId] ?? 0)
  return <TaskForm key={`${pageId}:${handedOn}`} {...props} />
}

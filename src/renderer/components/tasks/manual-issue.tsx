import { FolderIcon } from 'lucide-react'
import { createRef, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { priorityLabel } from '../../lib/issue-properties'
import { isSubmitKey, MODIFIER_KEYS } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { pickedProject, useIssueChat } from '../../store/issue-chat-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { PriorityIcon } from '../issues/issue-icons'
import { PriorityPicker } from '../issues/property-picker'
import { TitleField } from '../issues/title-field'
import { dropdownMenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Kbd, KbdGroup } from '../ui/kbd'
import { Fold, ProjectPicker, queuedAgent } from './chat-parts'
import { flyToRow } from './fly'

/** The description of the issue written by hand. */
const description = createRef<DescriptionEditorHandle>()

/** Whether `target` is in the description of the issue written by hand. */
const inDescription = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-testid=manual-body]') !== null

/**
 * Adds the pictures and videos among `files` to the description of the
 * issue written by hand: at `point` where that is over it, else at its end.
 * Returns whether any was added.
 */
export function addToManualIssue(files: File[], point?: { x: number; y: number }): boolean {
  return description.current?.addFiles(files, point) ?? false
}

/**
 * Adds the pictures and videos among `files` dropped at `point` on the
 * issue written by hand to its description (see `addToManualIssue`), and
 * puts the keyboard at its end, which shows the issue in full.
 */
export function dropOnManualIssue(files: File[], point: { x: number; y: number }): void {
  addToManualIssue(files, point)
  requestAnimationFrame(() => description.current?.focus('end'))
}

/**
 * The issue written by hand, as a card at the top of the Tasks page: its
 * title, then its description, which is the New issue dialog's, with block
 * handles in the room on its left and pictures and videos pasted, dropped
 * or picked from its `/` menu, and its priority and project beside Add to
 * queue, which fold away with `folded`, leaving the title's line. Pictures
 * and videos pasted into the title go at the description's end. ⌘ Enter
 * (Ctrl+Enter on Windows and Linux) opens the agents to queue the issue
 * for, as Add to queue does; while no project is picked, both open the
 * projects first, and the agents once one is.
 */
export function ManualIssue({ folded }: { folded: boolean }) {
  const manual = useIssueChat((state) => state.manual)
  const rev = useIssueChat((state) => state.manualRev)
  const dropping = useIssueChat((state) => state.dragging === 'manual')
  const lifted = useIssueChat((state) => state.using === 'manual')
  const title = useRef<HTMLTextAreaElement>(null)
  // Whether the agents to queue the issue for show, and where the keyboard
  // was as ⌘ Enter opened them.
  const [queueing, setQueueing] = useState(false)
  const queueFrom = useRef<HTMLElement | null>(null)
  // Whether the projects show, and whether the agents follow once one is picked.
  const [choosing, setChoosing] = useState(false)
  const thenQueue = useRef(false)

  // The agents to queue the issue for, or, while no project is picked, the projects first.
  const queue = () => {
    const { projects } = useAppStore.getState()
    // Without any project, queueing the issue adds one (see `queueManual`).
    if (
      projects.length === 0 ||
      pickedProject(useIssueChat.getState().projectId, projects) !== null
    ) {
      setQueueing(true)
      return
    }
    thenQueue.current = true
    // After the press that asked for them, which would otherwise close them again.
    requestAnimationFrame(() => setChoosing(true))
  }

  return (
    <article
      className={cn(
        // On the left, the room the description's block handles show in, as in the New issue dialog.
        'cursor-text rounded-2xl border bg-card pr-5 pl-14 text-sm text-card-foreground transition-[padding,box-shadow] duration-200',
        folded ? 'py-3' : 'pt-4 pb-3.5',
        lifted && 'shadow-[0_2px_8px_0_#0000000a,0_4px_24px_0_#00000008]',
        dropping && 'ring-2 ring-ring/50',
      )}
      // A press on the card around its fields writes in its title.
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        title.current?.focus()
      }}
      // Before the title and the description, which would otherwise take it.
      onKeyDownCapture={(event) => {
        if (!isSubmitKey(event)) return
        event.preventDefault()
        event.stopPropagation()
        if (useIssueChat.getState().manual.title.trim() === '') return
        queueFrom.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        queue()
      }}
      // The description takes what is pasted into it by itself.
      onPasteCapture={(event) => {
        if (inDescription(event.target)) return
        if (addToManualIssue(Array.from(event.clipboardData.files))) event.preventDefault()
      }}
      aria-label="Issue"
      data-way="manual"
      data-dragging={dropping || undefined}
      data-testid="manual-issue"
    >
      <TitleField
        ref={title}
        value={manual.title}
        onChange={(value) => useIssueChat.getState().editManual({ title: value })}
        onEnter={() => description.current?.focus()}
        onEscape={(field) => field.blur()}
        placeholder="Issue title"
        aria-label="Title"
        className="text-[17px]/6 font-semibold md:text-[17px]/6"
        data-user-text=""
        data-testid="manual-title"
      />
      {/* Over the card's room on the left too, so that it does not cut off the description's handles there. */}
      <Fold open={!folded} className="-ml-14">
        <DescriptionEditor
          // A new editor for each issue, since an editor only shows what it starts with.
          key={rev}
          ref={description}
          markdown={manual.body}
          onChange={(markdown) => useIssueChat.getState().editManual({ body: markdown })}
          placeholder="Press / to insert blocks"
          blockHandle
          // On this computer, as the New issue dialog's are, whichever project the issue is for.
          mediaPlaceId={null}
          // Over that room, so that its handles stay as the pointer goes over to them.
          className="mt-2 pl-14 [&_.tiptap]:min-h-12"
          testId="manual-body"
        />
        {/* Out over the room on the card's left, as far in as on its right. */}
        <footer className="mt-4 flex items-center gap-1.5 pl-5">
          <PriorityPicker
            value={manual.priority}
            onChange={(priority) => useIssueChat.getState().editManual({ priority })}
            triggerProps={{
              render: (
                <Button
                  variant="outline"
                  size="xs"
                  className="rounded-full px-2.5"
                  aria-label={`Priority: ${priorityLabel(manual.priority)}`}
                  data-testid="manual-priority"
                  data-priority={manual.priority}
                />
              ),
            }}
          >
            <PriorityIcon priority={manual.priority} className="size-3.5" />
            {manual.priority === 0 ? 'Priority' : priorityLabel(manual.priority)}
          </PriorityPicker>
          <ManualProject
            open={choosing}
            onOpenChange={setChoosing}
            onOpenChangeComplete={(shown) => {
              if (shown || !thenQueue.current) return
              thenQueue.current = false
              // On to the agents, as the issue was to be queued, once a project was picked.
              if (pickedProject(useIssueChat.getState().projectId) !== null) setQueueing(true)
            }}
            // Back to where the keyboard was as the issue was to be queued, else to the chip.
            finalFocus={() => (thenQueue.current ? (queueFrom.current ?? true) : true)}
          />
          <div className="flex-1" />
          {/* Where the card is narrow, it leaves Add to queue the room. */}
          <KbdGroup aria-hidden className="mr-1.5 @max-[32rem]/chat:hidden">
            <Kbd>{MODIFIER_KEYS.mod}</Kbd>
            <Kbd>↵</Kbd>
          </KbdGroup>
          <QueueButton
            open={queueing}
            onOpenChange={(shown) => {
              if (!shown) {
                setQueueing(false)
                return
              }
              // Opened with the button, the keyboard goes back to the button.
              queueFrom.current = null
              queue()
            }}
            returnTo={queueFrom}
            title={title}
          />
        </footer>
      </Fold>
    </article>
  )
}

/**
 * The project of the issue written by hand, which the tray over the chat's
 * box shares: none until one is picked.
 */
function ManualProject({
  open,
  onOpenChange,
  onOpenChangeComplete,
  finalFocus,
}: {
  open: boolean
  onOpenChange(open: boolean): void
  onOpenChangeComplete(open: boolean): void
  finalFocus(): boolean | HTMLElement
}) {
  const chosen = useIssueChat((state) => state.projectId)
  const projects = useAppStore((state) => state.projects)
  const projectId = pickedProject(chosen, projects)
  const project = projects.find((candidate) => candidate.id === projectId) ?? null
  return (
    <ProjectPicker
      projectId={projectId}
      onChange={(picked) => useIssueChat.getState().setProject(picked)}
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      side="bottom"
      finalFocus={finalFocus}
      trigger={
        <Button
          variant="outline"
          size="xs"
          className="min-w-0 shrink rounded-full px-2.5"
          aria-label={project === null ? 'Project' : `Project: ${project.name}`}
          data-testid="manual-project"
          data-project={project?.id ?? ''}
        />
      }
    >
      <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span
        className={cn('truncate', project === null && 'text-muted-foreground')}
        data-user-text=""
      >
        {project === null ? 'Choose project' : project.name}
      </span>
    </ProjectPicker>
  )
}

/**
 * Add to queue, at the end of the issue's footer: it opens the agents to
 * queue the issue for, as ⌘ Enter in the issue does (`open`). Once one is
 * picked, the issue is queued, its `title` gliding into its row of the
 * queue, and the card starts over empty, with the keyboard in its title;
 * otherwise the keyboard goes back to `returnTo`, where it was as ⌘ Enter
 * opened them, or else to the button.
 */
function QueueButton({
  open,
  onOpenChange,
  returnTo,
  title,
}: {
  open: boolean
  onOpenChange(open: boolean): void
  returnTo: RefObject<HTMLElement | null>
  title: RefObject<HTMLTextAreaElement | null>
}) {
  const titled = useIssueChat((state) => state.manual.title.trim() !== '')
  const picked = useRef(false)
  // Each time the agents show, none is picked yet.
  useLayoutEffect(() => {
    if (open) picked.current = false
  }, [open])
  return (
    <DropdownMenu open={open && titled} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={<Button size="sm" disabled={!titled} data-testid="manual-queue" />}
      >
        Add to queue
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-auto min-w-52"
        // Once it is queued the next issue is written; otherwise back to where the keyboard was.
        finalFocus={() => (picked.current ? (title.current ?? false) : (returnTo.current ?? true))}
      >
        <ChatAgentMenuEntries
          components={dropdownMenuParts}
          testId="manual-queue-agent"
          failure="Could not queue the issue."
          onSelect={(agentId) => {
            const agent = queuedAgent(agentId)
            if (agent === null) return
            picked.current = true
            // With what was typed into the description a moment ago.
            description.current?.flush()
            void useIssueChat
              .getState()
              .queueManual(agent, (issueId, commit) => flyToRow(title.current, issueId, commit))
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

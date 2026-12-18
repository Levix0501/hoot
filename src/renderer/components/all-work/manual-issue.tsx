import {
  createRef,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react'
import { priorityLabel } from '../../lib/issue-properties'
import { isSubmitKey, MODIFIER_KEYS } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useIssueChat } from '../../store/issue-chat-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { PriorityIcon } from '../issues/issue-icons'
import { PriorityPicker } from '../issues/property-picker'
import { TitleField } from '../issues/title-field'
import { dropdownMenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Kbd, KbdGroup } from '../ui/kbd'
import { chatField, ProjectChip, queuedAgent, useChatProjectId } from './chat-parts'
import { flyToRow } from './fly'

/** The column the parts of the issue written by hand share, as wide as the New issue dialog. */
const COLUMN = 'mx-auto w-full max-w-3xl'

/** The description of the issue written by hand, while it shows. */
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
 * The All work page's chat while issues are written by hand, laid out as
 * the New issue dialog is: the issue's title and its description, which has
 * block handles and takes pictures and videos pasted, dropped or picked from
 * its `/` menu, over its priority and project beside Add to queue. Pictures
 * and videos pasted into the title, or dropped anywhere else on the All work
 * page (see `addToManualIssue`), go at the description's end. ⌘ Enter
 * (Ctrl+Enter on Windows and Linux) opens the agents to queue the issue
 * for, as Add to queue does.
 */
export function ManualIssue() {
  const manual = useIssueChat((state) => state.manual)
  const rev = useIssueChat((state) => state.manualRev)
  const dragging = useIssueChat((state) => state.dragging)
  const chosen = useIssueChat((state) => state.projectId)
  const projectId = useChatProjectId(chosen)
  const title = useRef<HTMLTextAreaElement>(null)
  const page = useRef<HTMLDivElement>(null)
  // Whether the agents to queue the issue for show, and where the keyboard
  // was as ⌘ Enter opened them.
  const [queueing, setQueueing] = useState(false)
  const queueFrom = useRef<HTMLElement | null>(null)

  // A press beside the fields writes in the title, or at the end of the description under it.
  const pressBeside = (event: MouseEvent) => {
    if (event.target !== event.currentTarget && event.target !== page.current) return
    event.preventDefault()
    const body = page.current?.querySelector('[data-testid=manual-body]')
    if (body && event.clientY > body.getBoundingClientRect().bottom) {
      description.current?.focus('end')
    } else {
      title.current?.focus()
    }
  }

  return (
    <div
      // The text size of a dialog, which what it does not set itself goes by.
      className="flex min-h-0 flex-1 flex-col text-sm"
      // Before the title and the description, which would otherwise take it.
      onKeyDownCapture={(event) => {
        if (!isSubmitKey(event)) return
        event.preventDefault()
        event.stopPropagation()
        if (useIssueChat.getState().manual.title.trim() === '') return
        queueFrom.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        setQueueing(true)
      }}
      // The description takes what is pasted into it by itself.
      onPasteCapture={(event) => {
        if (inDescription(event.target)) return
        if (addToManualIssue(Array.from(event.clipboardData.files))) event.preventDefault()
      }}
      data-dragging={dragging || undefined}
      data-testid="manual-issue"
    >
      <div
        className="min-h-0 flex-1 cursor-text overflow-y-auto"
        onMouseDown={pressBeside}
        data-testid="manual-scroll"
      >
        <div
          ref={page}
          className={cn(
            // Room on the left for the description's block handles.
            COLUMN,
            'min-h-full pt-5 pr-10 pb-6 pl-14 @max-[30rem]/chat:pr-6',
            dragging &&
              'rounded-2xl bg-ring/5 outline-2 -outline-offset-8 outline-ring/60 outline-dashed',
          )}
        >
          <TitleField
            ref={title}
            value={manual.title}
            onChange={(value) => useIssueChat.getState().editManual({ title: value })}
            onEnter={() => description.current?.focus()}
            placeholder="Issue title"
            aria-label="Title"
            autoFocus
            className="text-2xl font-semibold md:text-2xl"
            data-user-text=""
            data-testid="manual-title"
          />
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
            className="mt-4 [&_.tiptap]:min-h-40"
            testId="manual-body"
          />
        </div>
      </div>
      <div className="shrink-0 border-t">
        <div className={cn(COLUMN, 'flex items-center gap-1.5 px-4 py-3')}>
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
          <ProjectChip
            projectId={projectId}
            onChange={(picked) => useIssueChat.getState().setProject(picked)}
            // Over the footer, at the foot of the window.
            side="top"
            testId="manual-project"
          />
          <div className="flex-1" />
          <KbdGroup aria-hidden className="mr-1.5">
            <Kbd>{MODIFIER_KEYS.mod}</Kbd>
            <Kbd>↵</Kbd>
          </KbdGroup>
          <QueueButton
            open={queueing}
            onOpenChange={(shown) => {
              // Opened with the button, the keyboard goes back to the button.
              if (shown) queueFrom.current = null
              setQueueing(shown)
            }}
            returnTo={queueFrom}
            title={title}
          />
        </div>
      </div>
    </div>
  )
}

/**
 * Add to queue, at the end of the issue's footer: it opens the agents to
 * queue the issue for, as ⌘ Enter in the issue does (`open`). Once one is
 * picked, the issue is queued, its `title` gliding into its row of the
 * queue, and the page starts over empty, with the keyboard in its title;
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
        side="top"
        align="end"
        className="w-auto min-w-52"
        // Once it is queued the next issue is written; otherwise back to where the keyboard was.
        finalFocus={() => (picked.current ? (chatField() ?? false) : (returnTo.current ?? true))}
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

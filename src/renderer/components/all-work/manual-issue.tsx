import { useRef, useState } from 'react'
import { priorityLabel } from '../../lib/issue-properties'
import { isSubmitKey } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useIssueChat } from '../../store/issue-chat-store'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { PriorityIcon } from '../issues/issue-icons'
import { PriorityPicker } from '../issues/property-picker'
import { TitleField } from '../issues/title-field'
import { Button } from '../ui/button'
import { AttachButton, ChatBoxFrame, ProjectChip, useChatProjectId } from './chat-parts'

/**
 * The chat's box while issues are written by hand: a title over a
 * description, with pictures, videos and files pasted in, dropped on the
 * page or picked with the paperclip, a priority, and the project it is
 * about. Confirm, or ⌘ Enter (Ctrl+Enter on Windows and Linux), puts it in
 * the conversation as a confirmed card, with the agents to queue it for
 * shown at once, as an issue the agent wrote is once confirmed.
 */
export function ManualBox({ roomy }: { roomy: boolean }) {
  const manual = useIssueChat((state) => state.manual)
  const rev = useIssueChat((state) => state.manualRev)
  const chosen = useIssueChat((state) => state.projectId)
  const projectId = useChatProjectId(chosen)
  const title = useRef<HTMLTextAreaElement>(null)
  const body = useRef<DescriptionEditorHandle>(null)
  const [confirming, setConfirming] = useState(false)
  const empty = manual.title.trim() === ''

  const confirm = async () => {
    if (empty || confirming) return
    setConfirming(true)
    try {
      // With what was typed into the description a moment ago.
      await useIssueChat.getState().confirmManual(body.current?.flush())
    } finally {
      setConfirming(false)
    }
  }

  return (
    <ChatBoxFrame
      field={title}
      testId="manual-box"
      // Before the description, where ⌘ Enter would otherwise break the line.
      onKeyDownCapture={(event) => {
        if (!isSubmitKey(event)) return
        event.preventDefault()
        event.stopPropagation()
        void confirm()
      }}
      // Files pasted are attached, before the description takes them.
      onPasteCapture={(event) => {
        const files = Array.from(event.clipboardData.files)
        if (files.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        void useIssueChat.getState().attach(files)
      }}
    >
      <div className="px-4 pt-3.5">
        <TitleField
          ref={title}
          value={manual.title}
          onChange={(value) => useIssueChat.getState().editManual({ title: value })}
          onEnter={() => body.current?.focus()}
          placeholder="Issue title"
          aria-label="Title"
          autoFocus
          className="text-[15px]/6 font-semibold md:text-[15px]/6"
          data-user-text=""
          data-testid="manual-title"
        />
        <DescriptionEditor
          // A new editor for each issue, since an editor only shows what it starts with.
          key={rev}
          ref={body}
          markdown={manual.body}
          onChange={(markdown) => useIssueChat.getState().editManual({ body: markdown })}
          placeholder="Add description…"
          className={cn(
            'mt-1 max-h-[40vh] overflow-y-auto',
            roomy ? '[&_.tiptap]:min-h-24' : '[&_.tiptap]:min-h-10',
          )}
          testId="manual-body"
        />
      </div>
      <div className="flex items-center gap-0.5 px-2 pt-1 pb-2">
        <AttachButton />
        <PriorityPicker
          value={manual.priority}
          onChange={(priority) => useIssueChat.getState().editManual({ priority })}
          triggerProps={{
            render: (
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0 shrink rounded-full font-normal text-muted-foreground"
                aria-label={`Priority: ${priorityLabel(manual.priority)}`}
                data-testid="manual-priority"
                data-priority={manual.priority}
              />
            ),
          }}
        >
          <PriorityIcon priority={manual.priority} className="size-3.5" />
          <span className="truncate">
            {manual.priority === 0 ? 'Priority' : priorityLabel(manual.priority)}
          </span>
        </PriorityPicker>
        <ProjectChip
          projectId={projectId}
          onChange={(picked) => useIssueChat.getState().setProject(picked)}
          variant="box"
          finalFocus={title}
          testId="manual-project"
        />
        <div className="flex-1" />
        <Button
          size="sm"
          className="shrink-0 rounded-full"
          disabled={empty || confirming}
          // The field keeps the keyboard.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void confirm()}
          data-testid="manual-confirm"
        >
          Confirm
        </Button>
      </div>
    </ChatBoxFrame>
  )
}

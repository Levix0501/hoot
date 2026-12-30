import './plan-editor.css'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useMessages } from '../../lib/messages'
import { isSubmitKey } from '../../lib/shortcuts'
import { DescriptionEditor, type DescriptionEditorHandle } from '../issues/description-editor'
import { composes } from './composer'

/** How far down from the top of what is in sight the middle of its first line is, in CSS pixels. */
const FIRST_LINE = 24

/** Whether something happened in the editor itself, rather than in a menu of its own, which lies over the page. */
const isInside = (event: { currentTarget: Element; target: EventTarget }) =>
  event.currentTarget.contains(event.target as Node)

/**
 * The plan where the user edits it, in place of what shows it (`children`),
 * which stays until the editor is there. What they type is taken in as they
 * do: there is nothing to save. ⌘↵ approves it, Escape goes back.
 */
export function PlanEditor({
  text,
  onEdit,
  onApprove,
  onLeave,
  children,
}: {
  text: string
  onEdit: (text: string) => void
  onApprove: () => void
  onLeave: () => void
  children: ReactNode
}) {
  const { chatView } = useMessages()
  const editor = useRef<DescriptionEditorHandle>(null)
  const page = useRef<HTMLDivElement>(null)
  const [isShown, setIsShown] = useState(false)
  useLayoutEffect(() => {
    if (!isShown) return
    // Where the user reads, so that nothing moves.
    const content = page.current!.querySelector('.notra-content > *') ?? page.current!
    const { top } = page.current!.closest('[data-card-scroll]')!.getBoundingClientRect()
    editor.current?.focus({ x: content.getBoundingClientRect().left, y: top + FIRST_LINE })
  }, [isShown])

  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (!isSubmitKey(event) || !isInside(event)) return
    // Before the editor, which takes it for a new line.
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    editor.current?.flush()
    onApprove()
  }
  return (
    <>
      {!isShown && children}
      <div
        ref={page}
        hidden={!isShown}
        onKeyDownCapture={onKeyDownCapture}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || composes(event) || !isInside(event)) return
          event.stopPropagation()
          onLeave()
        }}
        // The page would put the keyboard where a message is written, and what is pasted into that.
        onClick={(event) => event.stopPropagation()}
        onPaste={(event) => event.stopPropagation()}
      >
        <DescriptionEditor
          ref={editor}
          markdown={text}
          onChange={(edited) => {
            // A plan that says nothing is none.
            if (edited.trim() !== '') onEdit(edited)
          }}
          onShown={() => setIsShown(true)}
          placeholder={chatView.plan}
          ariaLabel={chatView.plan}
          className="chat-plan-editor"
          testId="chat-plan-editor"
        />
      </div>
    </>
  )
}

import { ChevronRightIcon, XIcon } from 'lucide-react'
import { useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { isSubmitKey, MODIFIER_KEYS } from '../lib/shortcuts'
import { cn } from '../lib/utils'
import { focusAfterOverlay } from '../store/app-store'
import { DescriptionEditor, type DescriptionEditorHandle } from './issues/description-editor'
import { TitleField } from './issues/title-field'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog'
import { Kbd, KbdGroup } from './ui/kbd'

export interface ComposerDialogHandle {
  /** Hands on what was typed in the body editor and returns its current Markdown, if mounted. */
  flush(): string | undefined
}

export interface ComposerDialogProps {
  open: boolean
  onOpenChange(open: boolean): void
  /** Control shown before the chevron and heading in the top bar (for example, a project picker). */
  headerPrefix?: ReactNode
  heading: ReactNode
  title: string
  onTitleChange(value: string): void
  titlePlaceholder: string
  titleAriaLabel?: string
  titleMaxLength?: number
  body: string
  onBodyChange(markdown: string): void
  onBodyEmptyChange?(empty: boolean): void
  bodyPlaceholder?: string
  bodyAriaLabel?: string
  /** Where the pictures and videos added to the body are kept (see `DescriptionEditor`'s `mediaPlaceId`); without it, none can be added. */
  bodyMediaPlaceId?: number | null
  /** Changing this key remounts the body editor so it loads the current `body` Markdown. */
  editorKey?: string | number
  /** Controls placed on the left side of the footer. */
  footerStart?: ReactNode
  /** Action buttons placed on the right side of the footer, after the submit shortcut hint. */
  footerEnd?: ReactNode
  /** Called on ⌘ Enter / Ctrl+Enter (`altKey = false`) and ⌘⌥ Enter / Ctrl+Alt+Enter (`altKey = true`). */
  onSubmit(altKey: boolean): void
  className?: string
  testId?: string
  headingTestId?: string
  closeTestId?: string
  titleTestId?: string
  bodyTestId: string
  ref?: Ref<ComposerDialogHandle>
}

/**
 * Shared Linear-style composer modal used for creating issues and creating or
 * editing routines: a top bar with an optional prefix control and heading, a
 * scrollable page with a single-paragraph title over a rich-text Markdown
 * editor with block handles, and a footer with property controls, a ⌘↵ hint,
 * and submit actions.
 */
export function ComposerDialog({
  open,
  onOpenChange,
  headerPrefix,
  heading,
  title,
  onTitleChange,
  titlePlaceholder,
  titleAriaLabel = 'Title',
  titleMaxLength,
  body,
  onBodyChange,
  onBodyEmptyChange,
  bodyPlaceholder = 'Press / to insert blocks',
  bodyAriaLabel,
  bodyMediaPlaceId,
  editorKey,
  footerStart,
  footerEnd,
  onSubmit,
  className,
  testId,
  headingTestId,
  closeTestId,
  titleTestId,
  bodyTestId,
  ref,
}: ComposerDialogProps) {
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const bodyRef = useRef<DescriptionEditorHandle>(null)

  useImperativeHandle(ref, () => ({
    flush: () => bodyRef.current?.flush(),
  }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        initialFocus={titleRef}
        finalFocus={focusAfterOverlay}
        // Below the window's top row, whose blank parts drag the window; the same height whatever is written.
        className={cn(
          'top-[max(3rem,7vh)] flex h-[min(80vh,720px)] translate-y-0 flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-3xl',
          className,
        )}
        // Before the body editor, where ⌘ Enter / Ctrl+Enter would otherwise break the line.
        onKeyDownCapture={(event) => {
          if (isSubmitKey(event, { allowAlt: true })) {
            event.preventDefault()
            event.stopPropagation()
            onSubmit(event.altKey)
          }
        }}
        data-testid={testId}
      >
        <div className="flex shrink-0 items-center gap-1 pt-3 pr-3 pl-4">
          {headerPrefix && (
            <>
              {headerPrefix}
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </>
          )}
          <DialogTitle className="min-w-0 text-[13px] font-normal" data-testid={headingTestId}>
            {heading}
          </DialogTitle>
          <div className="flex-1" />
          <DialogClose
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Close" data-testid={closeTestId} />
            }
          >
            <XIcon />
          </DialogClose>
        </div>

        <div
          className="min-h-0 flex-1 cursor-text overflow-y-auto pt-5 pr-10 pb-6 pl-14"
          // A press around the text writes in the title beside it, or at the body's end under it.
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return
            const field = titleRef.current
            const editor = event.currentTarget.querySelector('.notra-editor')
            if (field && event.clientY <= field.getBoundingClientRect().bottom) {
              event.preventDefault()
              field.focus()
            } else if (editor && event.clientY > editor.getBoundingClientRect().bottom) {
              event.preventDefault()
              bodyRef.current?.focus('end')
            }
          }}
        >
          <TitleField
            ref={titleRef}
            value={title}
            maxLength={titleMaxLength}
            onChange={onTitleChange}
            onEnter={() => bodyRef.current?.focus()}
            placeholder={titlePlaceholder}
            aria-label={titleAriaLabel}
            className="text-2xl font-semibold md:text-2xl"
            data-user-text=""
            data-testid={titleTestId}
          />
          <DescriptionEditor
            key={editorKey}
            ref={bodyRef}
            markdown={body}
            onChange={onBodyChange}
            onEmptyChange={onBodyEmptyChange}
            placeholder={bodyPlaceholder}
            ariaLabel={bodyAriaLabel}
            blockHandle
            mediaPlaceId={bodyMediaPlaceId}
            // Over the room on the page's left, where its block handles show,
            // so that they stay as the pointer goes over to them.
            className="mt-4 -ml-14 pl-14 [&_.tiptap]:min-h-40"
            testId={bodyTestId}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-t px-4 py-3">
          {footerStart}
          <div className="flex-1" />
          <KbdGroup aria-hidden className="mr-1.5">
            <Kbd>{MODIFIER_KEYS.mod}</Kbd>
            <Kbd>↵</Kbd>
          </KbdGroup>
          {footerEnd}
        </div>
      </DialogContent>
    </Dialog>
  )
}

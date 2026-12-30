import { ArrowLeft01Icon, Cancel01Icon, Delete02Icon } from '@hugeicons/core-free-icons'
import { useState, type ReactNode } from 'react'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { closeForms, leaveForms } from '../../store/form-store'
import { Icon } from '../icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { DialogClose, DialogFooter, DialogTitle } from '../ui/dialog'

/** What a form is for, on the button that Enter in a field presses too. */
export interface FormSubmit {
  label: string
  ready: boolean
  onSubmit: () => void
}

/**
 * A form in the form dialog: what it is about, its fields, and at its foot,
 * what deletes it at the start, and Cancel and what it is for at the end. One
 * opened from another has a way back to that at the top.
 */
export function FormPage({
  mark,
  title,
  nested,
  remove,
  submit,
  bodyClassName,
  testId,
  children,
}: {
  mark?: ReactNode
  title: string
  /** Whether it was opened from another. */
  nested: boolean
  remove?: ReactNode
  /** Without it, the form has no foot: picking something in it is all there is to do. */
  submit?: FormSubmit
  bodyClassName?: string
  testId: string
  children: ReactNode
}) {
  const t = useMessages()
  return (
    <form
      className="flex max-h-[min(42rem,calc(100svh-4rem))] min-w-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        if (submit?.ready) submit.onSubmit()
      }}
      data-testid={testId}
    >
      <div className="relative z-2 flex h-12 shrink-0 items-center gap-2 pr-3 pl-4">
        {nested && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5"
            aria-label={t.settings.back}
            onClick={() => leaveForms()}
            data-testid="form-back"
          >
            <Icon icon={ArrowLeft01Icon} />
          </Button>
        )}
        {mark}
        <DialogTitle className="min-w-0 flex-1 truncate text-sm leading-normal">
          {title}
        </DialogTitle>
        <DialogClose
          render={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t.common.close} />
          }
        >
          <Icon icon={Cancel01Icon} />
        </DialogClose>
      </div>
      <div
        className={cn(
          'min-h-0 flex-1 overflow-y-auto pl-4 scrollbar-pr-4 fade-y-4/popover before:-mb-3',
          bodyClassName,
        )}
      >
        {children}
      </div>
      {submit && (
        <DialogFooter className="m-0 shrink-0 flex-row items-center px-4 py-3 sm:flex-row">
          {remove}
          <span className="flex-1" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => leaveForms()}
            data-testid="form-cancel"
          >
            {t.common.cancel}
          </Button>
          <Button type="submit" size="sm" disabled={!submit.ready} data-testid="form-submit">
            {submit.label}
          </Button>
        </DialogFooter>
      )}
    </form>
  )
}

/** Deletes what a form is about, once the question has been answered, and closes the dialog. */
export function FormDelete({
  title,
  description,
  onDelete,
}: {
  title: string
  description: string
  onDelete: () => void
}) {
  const t = useMessages()
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-2 text-destructive hover:text-destructive"
        onClick={() => setAsking(true)}
        data-testid="form-delete"
      >
        <Icon icon={Delete02Icon} />
        {t.common.delete}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent data-testid="form-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                onDelete()
                closeForms()
              }}
              data-testid="form-delete-confirm"
            >
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

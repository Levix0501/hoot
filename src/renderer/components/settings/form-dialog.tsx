import { useLayoutEffect, useRef } from 'react'
import { cn } from '../../lib/utils'
import { focusAfterOverlay } from '../../store/app-store'
import { closeForms, leaveForms, useForms, type Form } from '../../store/form-store'
import { Dialog, DialogContent } from '../ui/dialog'
import { AgentForm } from './agent-form'
import { NewProviderForm, ProviderPresets } from './new-provider-form'
import { ProviderForm } from './provider-form'

/** A form, by what it makes or changes. */
function FormOf({ form, nested }: { form: Form; nested: boolean }) {
  switch (form.kind) {
    case 'agent':
      return <AgentForm {...form} nested={nested} />
    case 'provider':
      return <ProviderForm {...form} nested={nested} />
    case 'provider-presets':
      return <ProviderPresets {...form} nested={nested} />
    case 'new-provider':
      return <NewProviderForm {...form} nested={nested} />
  }
}

/**
 * The dialog in which what has more than one field is made and changed, one
 * form at a time: one opened from another takes its place, and goes back to it
 * with Back or Escape, where what was typed is still there. The keyboard focus
 * goes back to where it was in that one.
 */
export function FormDialog() {
  const open = useForms((state) => state.open)
  const forms = useForms((state) => state.forms)
  const popup = useRef<HTMLDivElement>(null)
  /** What had the keyboard focus last in each form. */
  const focused = useRef(new Map<number, HTMLElement>())
  const shown = forms.at(-1)?.key
  useLayoutEffect(() => {
    const form = popup.current?.querySelector(`[data-form="${shown}"]`)
    // A field of the form may have taken it as it was drawn.
    if (shown === undefined || !form || form.contains(document.activeElement)) return
    const last = focused.current.get(shown)
    ;(last?.isConnected ? last : popup.current)?.focus({ preventScroll: true })
  }, [shown])

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        if (details.reason === 'escape-key' && forms.length > 1) {
          details.cancel()
          leaveForms()
        } else closeForms()
      }}
      onOpenChangeComplete={(opened) => {
        if (opened) return
        focused.current.clear()
        useForms.setState({ forms: [] })
      }}
    >
      <DialogContent
        ref={popup}
        showCloseButton={false}
        className="gap-0 p-0 sm:max-w-lg"
        initialFocus={popup}
        finalFocus={focusAfterOverlay}
        data-testid="form-dialog"
      >
        {forms.map(({ key, form }, index) => (
          <div
            key={key}
            className={cn('min-w-0', key !== shown && 'hidden')}
            // Not what is opened from it, as a list of models is, which is drawn apart from it.
            onFocus={({ currentTarget, target }) => {
              if (currentTarget.contains(target)) focused.current.set(key, target)
            }}
            data-form={key}
          >
            <FormOf form={form} nested={index > 0} />
          </div>
        ))}
      </DialogContent>
    </Dialog>
  )
}

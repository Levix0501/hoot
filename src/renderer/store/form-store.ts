import { create } from 'zustand'
import type { Provider } from '../../shared/providers'
import type { CodingToolId } from '../../shared/tools'

/** What the form dialog makes or changes. */
export type Form =
  /** An agent, by its id. */
  | { kind: 'agent'; id: string }
  /** A new agent, on a provider where one is given. `onMade` is told its id. */
  | { kind: 'agent'; id: null; providerId?: string; onMade?: (id: string) => void }
  /** A provider of the user's, by its id. */
  | { kind: 'provider'; id: string }
  /** The providers there are to add that a harness can run. */
  | { kind: 'provider-presets'; harness: CodingToolId; onAdded: (provider: Provider) => void }
  /** A provider to add: of a preset, or one of the user's own (`null`). */
  | { kind: 'new-provider'; presetId: string | null; onAdded: (provider: Provider) => void }

interface FormState {
  open: boolean
  /** The form shown last, after those it was opened from, each of which stays as it was left. */
  forms: readonly { key: number; form: Form }[]
}

/** The forms of the form dialog, the one in which the settings are made and changed. */
export const useForms = create<FormState>()(() => ({ open: false, forms: [] }))

let nextKey = 1

/** Opens the dialog with a form. */
export function openForm(form: Form): void {
  useForms.setState({ open: true, forms: [{ key: nextKey++, form }] })
}

/** Shows a form in place of the one shown, which comes back once it is left. */
export function openFormOver(form: Form): void {
  useForms.setState(({ forms }) => ({ forms: [...forms, { key: nextKey++, form }] }))
}

/** Closes the dialog, whose forms stay until it is out of sight. */
export function closeForms(): void {
  useForms.setState({ open: false })
}

/** Leaves so many forms for the one they were opened from, or closes the dialog where there is none. */
export function leaveForms(count = 1): void {
  const { forms } = useForms.getState()
  if (forms.length > count) useForms.setState({ forms: forms.slice(0, -count) })
  else closeForms()
}

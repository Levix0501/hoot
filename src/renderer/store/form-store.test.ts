import { beforeEach, describe, expect, it } from 'vitest'
import { closeForms, leaveForms, openForm, openFormOver, useForms, type Form } from './form-store'

const agent: Form = { kind: 'agent', id: 'agent-1' }
const presets: Form = { kind: 'provider-presets', harness: 'claude', onAdded: () => {} }
const provider: Form = { kind: 'new-provider', presetId: null, onAdded: () => {} }

const open = () => useForms.getState().open
const forms = () => useForms.getState().forms.map(({ form }) => form)
const keys = () => useForms.getState().forms.map(({ key }) => key)

beforeEach(() => useForms.setState({ open: false, forms: [] }))

describe('the forms of the form dialog', () => {
  it('go back one by one to that they were opened from, which stays as it was, and then close', () => {
    openForm(agent)
    openFormOver(presets)
    openFormOver(provider)
    const [first, second] = keys()
    expect(forms()).toEqual([agent, presets, provider])
    leaveForms()
    expect(keys()).toEqual([first, second])
    leaveForms()
    expect(keys()).toEqual([first])
    expect(open()).toBe(true)
    leaveForms()
    // Still there while the dialog closes.
    expect([open(), forms()]).toEqual([false, [agent]])
  })

  it('go back several at once, no further than to the first', () => {
    openForm(agent)
    openFormOver(presets)
    openFormOver(provider)
    leaveForms(2)
    expect([open(), forms()]).toEqual([true, [agent]])
    openForm(presets)
    openFormOver(provider)
    leaveForms(2)
    expect(open()).toBe(false)
  })

  it('close all at once, and open anew', () => {
    openForm(agent)
    const before = keys()
    openFormOver(presets)
    closeForms()
    expect([open(), forms()]).toEqual([false, [agent, presets]])
    openForm(agent)
    expect([open(), forms()]).toEqual([true, [agent]])
    // Drawn as one of its own, not as the one left.
    expect(keys()).not.toEqual(before)
  })
})

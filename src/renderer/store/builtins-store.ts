import { create } from 'zustand'
import {
  withPrompt,
  withSkill,
  withSkillInstalled,
  type Builtins,
  type PromptId,
  type SkillText,
} from '../../shared/builtins'
import { api } from '../lib/api'

interface BuiltinsState {
  /** The prompts and skills Hoot comes with, as the user has them, once read. */
  builtins: Builtins | null

  /** Reads them. Called once, as the window opens. */
  initialize(): Promise<void>
  /** Puts a text in a prompt's place (see `withPrompt`). */
  setPrompt(id: PromptId, text: string): void
  /** Puts a text in a skill's place (see `withSkill`). */
  setSkill(name: string, text: SkillText): void
  /** Installs a skill in the sessions that start from now on, or uninstalls it from them. */
  setSkillInstalled(name: string, installed: boolean): void
}

/**
 * The prompts and skills Hoot comes with, as the user has them: each change
 * shows at once and is saved by the main process, which makes the same one.
 */
export const useBuiltins = create<BuiltinsState>((set, get) => {
  /** Makes a change, and tells whether it changed anything. */
  const change = (make: (builtins: Builtins) => Builtins): boolean => {
    const { builtins } = get()
    if (builtins === null) return false
    const next = make(builtins)
    set({ builtins: next })
    return next !== builtins
  }
  return {
    builtins: null,

    async initialize() {
      set({ builtins: await api.getBuiltins() })
    },

    setPrompt(id, text) {
      if (change((builtins) => withPrompt(builtins, id, text))) api.setPrompt(id, text)
    },

    setSkill(name, text) {
      if (change((builtins) => withSkill(builtins, name, text))) api.setSkill(name, text)
    },

    setSkillInstalled(name, installed) {
      if (change((builtins) => withSkillInstalled(builtins, name, installed))) {
        api.setSkillInstalled(name, installed)
      }
    },
  }
})

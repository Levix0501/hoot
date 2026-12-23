import { create } from 'zustand'
import { messages } from '../../shared/i18n/messages'
import {
  GLOBAL_PLACE,
  placeHasSkill,
  skillFolderName,
  skillKey,
  withSkill,
  type SkillFolder,
  type SkillPlace,
  type SkillRef,
  type SkillsChange,
} from '../../shared/skills'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

/** What the user chose last for the skills they install, which the next ones start with. */
interface InstallChoices {
  /** Whether they go in one project, rather than being for every project. */
  inProject: boolean
  /** Whether Claude Code gets them, whose folder is its own. */
  claude: boolean
}

interface SkillsState {
  /** Where the user has skills, once read, as they are with every change made to them. */
  places: SkillPlace[] | null
  /** Those being installed or updated, by `skillKey`. */
  busy: string[]
  choices: InstallChoices

  /** Reads the skills anew, then asks their sources for newer ones. */
  refresh(): Promise<void>
  choose(choices: Partial<InstallChoices>): void
  /**
   * Installs skills that the last search found in a place, for Claude Code
   * only if told to. Gives the names of those that are there then.
   */
  install(names: string[], place: string, claude: boolean): Promise<string[]>
  /** Puts a skill in one of the two folders too, or takes it out of it where it is in both. */
  setFolder(skill: SkillRef, folder: SkillFolder, on: boolean): Promise<void>
  update(skills: SkillRef[]): Promise<void>
  /** Takes a skill off the list, which goes to the trash once the toast that offers it back does. */
  remove(skill: SkillRef): void
}

type Change = (places: SkillPlace[]) => SkillPlace[]

/** A skill taken off the list, which the user can have back while `gone` is `null`. */
interface Removal {
  skill: SkillRef
  change: Change
  toast: string | number
  /** Settles once it is in the trash, or could not get there. */
  gone: Promise<void> | null
}

/** The places until the skills are read, or where they cannot be: that of every project, without any. */
export const UNREAD: SkillPlace[] = [
  { id: GLOBAL_PLACE, project: null, folder: '', apart: true, skills: [] },
]

/**
 * The skills the user has for the agents of this computer: a change shows at
 * once, and the skills are as the main process has them, which makes it,
 * once it answers.
 */
export const useSkills = create<SkillsState>((set, get) => {
  /** The skills as the main process had them last. */
  let read: SkillPlace[] | null = null
  /** The changes that show before the main process has made them, in the order they were made. */
  let ahead: Change[] = []
  const removals = new Set<Removal>()

  const show = () => {
    if (read !== null) set({ places: ahead.reduce((places, change) => change(places), read) })
  }
  const isBusy = (skills: SkillRef[], busy: boolean) => {
    const keys = skills.map(skillKey)
    set((state) => ({
      busy: busy ? [...state.busy, ...keys] : state.busy.filter((key) => !keys.includes(key)),
    }))
  }

  /**
   * Waits for the answer to a change, which has the skills as they are with
   * it: the answers come in the order the changes were made. Tells what went
   * wrong.
   */
  const settle = async (answer: Promise<SkillsChange>, change?: Change): Promise<string | null> => {
    const { places, problem } = await answer
    read = places
    ahead = ahead.filter((candidate) => candidate !== change)
    show()
    return problem
  }

  const finish = (removal: Removal): Promise<void> => {
    removal.gone ??= settle(api.removeSkills([removal.skill]), removal.change).then((problem) => {
      removals.delete(removal)
      if (problem !== null) {
        toast.error(messages().settings.skills.couldNotRemove(removal.skill.name), {
          description: problem,
        })
      }
    })
    return removal.gone
  }
  // The toasts go with the window, and what they offer back then goes at once: Hoot may be quitting.
  window.addEventListener('pagehide', () => {
    const waiting = [...removals].filter(({ gone }) => gone === null)
    removals.clear()
    if (waiting.length > 0) void api.removeSkills(waiting.map(({ skill }) => skill))
  })

  return {
    places: null,
    busy: [],
    choices: { inProject: false, claude: true },

    async refresh() {
      try {
        read = await api.listSkills()
        show()
        read = await api.checkSkills()
        show()
      } catch (error) {
        console.error('Could not read the skills:', error)
        toast.error(messages().settings.skills.couldNotRead)
        read ??= UNREAD
        show()
      }
    },

    choose: (choices) => set((state) => ({ choices: { ...state.choices, ...choices } })),

    async install(names, place, claude) {
      const skills = names.map((name) => ({ place, name }))
      isBusy(skills, true)
      // Those by their names that were just taken off the list go to the trash first.
      const folders = names.map(skillFolderName)
      const before = [...removals].filter(
        ({ skill }) => skill.place === place && folders.includes(skillFolderName(skill.name)),
      )
      for (const removal of before) toast.dismiss(removal.toast)
      await Promise.all(before.map(finish))
      const problem = await settle(api.installSkills(names, place, claude))
      isBusy(skills, false)
      if (problem !== null) {
        const { couldNotInstall, couldNotInstallAll } = messages().settings.skills
        toast.error(names.length === 1 ? couldNotInstall(names[0]!) : couldNotInstallAll, {
          description: problem,
        })
      }
      const now = get().places?.find(({ id }) => id === place)
      return names.filter((name) => now !== undefined && placeHasSkill(now, name))
    },

    async setFolder(skill, folder, on) {
      const change: Change = (places) =>
        withSkill(places, skill, (before) => ({
          ...before,
          folders: { ...before.folders, [folder]: on },
        }))
      ahead = [...ahead, change]
      show()
      const problem = await settle(api.setSkillFolder(skill, folder, on), change)
      if (problem !== null) {
        toast.error(messages().settings.skills.couldNotChangeAgents(skill.name), {
          description: problem,
        })
      }
    },

    async update(skills) {
      isBusy(skills, true)
      const problem = await settle(api.updateSkills(skills))
      isBusy(skills, false)
      if (problem !== null) {
        const { couldNotUpdate, couldNotUpdateAll } = messages().settings.skills
        toast.error(skills.length === 1 ? couldNotUpdate(skills[0]!.name) : couldNotUpdateAll, {
          description: problem,
        })
      }
    },

    remove(skill) {
      const place = get().places?.find(({ id }) => id === skill.place)
      const change: Change = (places) => withSkill(places, skill, () => null)
      ahead = [...ahead, change]
      show()
      const { common, settings } = messages()
      const removal: Removal = {
        skill,
        change,
        toast: toast.info(
          place?.project
            ? settings.skills.removedFrom(skill.name, place.project.name)
            : settings.skills.removed(skill.name),
          {
            action: {
              label: common.undo,
              onClick: () => {
                removals.delete(removal)
                ahead = ahead.filter((candidate) => candidate !== change)
                show()
              },
            },
            onClose: () => {
              if (removals.has(removal)) void finish(removal)
            },
          },
        ),
        gone: null,
      }
      removals.add(removal)
    },
  }
})

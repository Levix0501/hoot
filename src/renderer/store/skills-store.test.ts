import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GLOBAL_PLACE,
  type InstalledSkill,
  type SkillFolder,
  type SkillPlace,
  type SkillRef,
  type SkillsChange,
} from '../../shared/skills'
import type { ToastOptions } from '../lib/toast'
import { useSkills } from './skills-store'

const { api, toast } = vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
  return {
    api: {
      listSkills: vi.fn<() => Promise<SkillPlace[]>>(),
      checkSkills: vi.fn<() => Promise<SkillPlace[]>>(),
      installSkills:
        vi.fn<(names: string[], place: string, claude: boolean) => Promise<SkillsChange>>(),
      setSkillFolder:
        vi.fn<(skill: SkillRef, folder: SkillFolder, on: boolean) => Promise<SkillsChange>>(),
      updateSkills: vi.fn<(skills: SkillRef[]) => Promise<SkillsChange>>(),
      removeSkills: vi.fn<(skills: SkillRef[]) => Promise<SkillsChange>>(),
    },
    toast: {
      info: vi.fn<(title: string, options: ToastOptions) => string>(),
      error: vi.fn<(title: string, options?: ToastOptions) => string>(),
      dismiss: vi.fn<(id: string) => void>(),
    },
  }
})
vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({ toast }))

/** Skills every agent but Claude Code has, and Claude Code those named with a `+`. */
function skills(names: string[]): InstalledSkill[] {
  return names.map((name) => ({
    name: name.replace('+', ''),
    description: '',
    source: null,
    page: null,
    folders: { claude: name.startsWith('+'), shared: true },
    outdated: false,
  }))
}

/** The skills of every project and those of one. */
function having(global: string[], project: string[] = []): SkillPlace[] {
  return [
    { id: GLOBAL_PLACE, project: null, folder: '', apart: true, skills: skills(global) },
    {
      id: '1/',
      project: { id: 1, name: 'shop' },
      folder: '',
      apart: true,
      skills: skills(project),
    },
  ]
}

const inGlobal = (name: string): SkillRef => ({ place: GLOBAL_PLACE, name })
const inShop = (name: string): SkillRef => ({ place: '1/', name })
const made = (places: SkillPlace[]): SkillsChange => ({ places, problem: null })
const failed = (places: SkillPlace[], problem: string): SkillsChange => ({ places, problem })
const shown = () => useSkills.getState().places

/** Shows the places as if they had just been read. */
async function read(places: SkillPlace[]): Promise<void> {
  api.listSkills.mockResolvedValueOnce(places)
  api.checkSkills.mockResolvedValueOnce(places)
  await useSkills.getState().refresh()
}

/** What the toast shown last can do. */
const lastToast = () => toast.info.mock.lastCall![1]

beforeEach(async () => {
  vi.resetAllMocks()
  toast.info.mockReturnValue('toast')
  useSkills.setState({ busy: [] })
  await read(having(['one', 'two'], ['one']))
})

describe('the skills', () => {
  it('change at once, and are as answered once the answer to each change comes', async () => {
    const first = Promise.withResolvers<SkillsChange>()
    const second = Promise.withResolvers<SkillsChange>()
    api.setSkillFolder.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { setFolder } = useSkills.getState()
    const one = setFolder(inGlobal('one'), 'claude', true)
    const two = setFolder(inGlobal('two'), 'claude', true)
    expect(shown()).toEqual(having(['+one', '+two'], ['one']))

    // Neither has the second change yet.
    await read(having(['one', 'two'], ['one']))
    expect(shown()).toEqual(having(['+one', '+two'], ['one']))
    first.resolve(made(having(['+one', 'two', 'new'], ['one'])))
    await one
    expect(shown()).toEqual(having(['+one', '+two', 'new'], ['one']))

    const last = having(['+one', '+two', 'new'], ['one'])
    second.resolve(made(last))
    await two
    expect(shown()).toBe(last)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('are as they were where a change was not made, which a toast says', async () => {
    const before = having(['one', 'two'], ['one'])
    api.setSkillFolder.mockResolvedValue(failed(before, 'It is full.'))
    await useSkills.getState().setFolder(inGlobal('one'), 'claude', true)
    expect(shown()).toBe(before)
    api.installSkills.mockResolvedValue(failed(before, 'It is gone.'))
    expect(await useSkills.getState().install(['three'], GLOBAL_PLACE, true)).toEqual([])
    const partly = having(['one', 'two', 'four'], ['one'])
    api.installSkills.mockResolvedValue(failed(partly, 'It is too long.'))
    expect(await useSkills.getState().install(['three', 'four'], GLOBAL_PLACE, true)).toEqual([
      'four',
    ])
    api.updateSkills.mockResolvedValue(failed(before, 'It is offline.'))
    await useSkills.getState().update([inGlobal('one')])
    await useSkills.getState().update([inGlobal('one'), inShop('one')])
    expect(toast.error.mock.calls).toEqual([
      ['Could not change which agents have "one".', { description: 'It is full.' }],
      ['Could not install "three".', { description: 'It is gone.' }],
      ['Could not install every skill.', { description: 'It is too long.' }],
      ['Could not update "one".', { description: 'It is offline.' }],
      ['Could not update every skill.', { description: 'It is offline.' }],
    ])
  })

  it('that are being installed or updated are busy until then', async () => {
    const installing = Promise.withResolvers<SkillsChange>()
    const updating = Promise.withResolvers<SkillsChange>()
    api.installSkills.mockReturnValue(installing.promise)
    api.updateSkills.mockReturnValue(updating.promise)
    const installed = useSkills.getState().install(['two', 'three'], '1/', false)
    const updated = useSkills.getState().update([inGlobal('one'), inGlobal('two')])
    expect(useSkills.getState().busy).toEqual([
      '1/\ntwo',
      '1/\nthree',
      'global\none',
      'global\ntwo',
    ])
    installing.resolve(made(having(['one', 'two'], ['one', 'two', 'three'])))
    expect(await installed).toEqual(['two', 'three'])
    expect(api.installSkills.mock.calls).toEqual([[['two', 'three'], '1/', false]])
    expect(useSkills.getState().busy).toEqual(['global\none', 'global\ntwo'])
    expect(shown()).toEqual(having(['one', 'two'], ['one', 'two', 'three']))
    updating.resolve(made(having(['one', 'two'], ['one', 'two', 'three'])))
    await updated
    expect(useSkills.getState().busy).toEqual([])
  })

  it('stay as they were read last where they cannot be read', async () => {
    const problem = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = shown()
    api.listSkills.mockRejectedValue(new Error('It ended.'))
    await useSkills.getState().refresh()
    expect(shown()).toEqual(before)
    expect(toast.error).toHaveBeenCalledWith('Could not read your skills.')
    problem.mockRestore()
  })
})

describe('a skill removed', () => {
  it('goes to the trash once its toast goes', async () => {
    useSkills.getState().remove(inShop('one'))
    expect(shown()).toEqual(having(['one', 'two'], []))
    expect(toast.info.mock.lastCall![0]).toBe('Removed one from shop')
    // Not until then, whatever is read or done meanwhile.
    await read(having(['one', 'two'], ['one']))
    api.setSkillFolder.mockResolvedValue(made(having(['+one', 'two'], ['one'])))
    await useSkills.getState().setFolder(inGlobal('one'), 'claude', true)
    expect(shown()).toEqual(having(['+one', 'two'], []))
    expect(api.removeSkills).not.toHaveBeenCalled()

    api.removeSkills.mockResolvedValue(made(having(['+one', 'two'], [])))
    lastToast().onClose!()
    await vi.waitFor(() => expect(api.removeSkills.mock.calls).toEqual([[[inShop('one')]]]))
    expect(shown()).toEqual(having(['+one', 'two'], []))
  })

  it('comes back with Undo, and stays', () => {
    useSkills.getState().remove(inGlobal('one'))
    expect(shown()).toEqual(having(['two'], ['one']))
    expect(toast.info.mock.lastCall![0]).toBe('Removed one')
    lastToast().action!.onClick()
    // The toast goes with it.
    lastToast().onClose!()
    expect(shown()).toEqual(having(['one', 'two'], ['one']))
    window.dispatchEvent(new Event('pagehide'))
    expect(api.removeSkills).not.toHaveBeenCalled()
  })

  it('comes back where it could not go, which a toast says', async () => {
    api.removeSkills.mockResolvedValue(failed(having(['one', 'two'], ['one']), 'It is open.'))
    useSkills.getState().remove(inGlobal('one'))
    lastToast().onClose!()
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not remove "one".', {
        description: 'It is open.',
      }),
    )
    expect(shown()).toEqual(having(['one', 'two'], ['one']))
  })

  it('goes to the trash with the window, along with the others', () => {
    api.removeSkills.mockReturnValue(new Promise(() => {}))
    useSkills.getState().remove(inGlobal('two'))
    lastToast().onClose!()
    useSkills.getState().remove(inGlobal('one'))
    useSkills.getState().remove(inShop('one'))
    window.dispatchEvent(new Event('pagehide'))
    lastToast().onClose!()
    expect(api.removeSkills.mock.calls).toEqual([
      [[inGlobal('two')]],
      [[inGlobal('one'), inShop('one')]],
    ])
    // The next test starts with all of them.
    for (const [, options] of toast.info.mock.calls) options.action!.onClick()
  })

  it('goes to the trash before another by its name is installed', async () => {
    const removing = Promise.withResolvers<SkillsChange>()
    api.removeSkills.mockReturnValue(removing.promise)
    api.installSkills.mockResolvedValue(made(having(['One', 'two', 'three'], ['one'])))
    useSkills.getState().remove(inShop('one'))
    useSkills.getState().remove(inGlobal('one'))
    const installed = useSkills.getState().install(['three', 'One'], GLOBAL_PLACE, true)
    expect(useSkills.getState().busy).toEqual(['global\nthree', 'global\nOne'])
    expect(toast.dismiss).toHaveBeenCalledTimes(1)
    lastToast().onClose!()
    expect(api.installSkills).not.toHaveBeenCalled()
    removing.resolve(made(having(['two'], ['one'])))
    expect(await installed).toEqual(['three', 'One'])
    expect(api.removeSkills.mock.calls).toEqual([[[inGlobal('one')]]])
    // The one removed from the project is still to be had back.
    expect(shown()).toEqual(having(['One', 'two', 'three'], []))
  })
})

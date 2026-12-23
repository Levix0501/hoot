import fs from 'node:fs/promises'
import path from 'node:path'
import type { BirpcReturn } from 'birpc'
import { z } from 'zod'
import { messages } from '../../shared/i18n/messages'
import {
  skillFolderName,
  type FoundSkills,
  type SkillFolder,
  type SkillPlace,
  type SkillRef,
  type SkillsChange,
} from '../../shared/skills'
import { firstLine } from '../../shared/updates'
import type { ListedSkill, SkillsFunctions } from '../../skills/protocol'
import type { Env } from '../env/env'
import { eachLimited } from '../worktrees/changes'
import type { GitContext } from '../worktrees/repositories'
import {
  addToFolder,
  foldersApart,
  refreshCopy,
  removeFromFolder,
  trashSkill,
  type Trash,
} from './skill-folders'
import { findPlaces, type Place, type SkillsProject } from './skill-places'
import { parseSkillSource } from './skill-source'
import { runSkillsCommand, startSkills, type SkillsProgram } from './skills-process'

/** How long the skills program may take to check a place for updates, for which it may download the sources. */
const CHECK_TIMEOUT_MS = 3 * 60_000

/** How long it may take to install the updates of a place. */
const UPDATE_TIMEOUT_MS = 10 * 60_000

/** How long what a check found is taken to hold: GitHub answers only so many questions an hour. */
const CHECK_AGAIN_MS = 10 * 60_000

/** In how many places at once the program checks for updates or installs them, each time in a process of its own. */
const PLACES_AT_ONCE = 3

/** What the program prints about each skill as it checks for updates or installs them. */
const commandResults = z.array(
  z.object({
    name: z.string().optional(),
    status: z.string(),
    error: z.string().optional(),
  }),
)

export interface SkillsServiceOptions extends Omit<SkillsProgram, 'env'> {
  /** The environment of the user's login shell. */
  env(): Promise<Env>
  /** The user's Git; `null` where there is none. */
  gitContext(): Promise<GitContext | null>
  /** The projects of the user's list, in its order. */
  projects(): Promise<SkillsProject[]>
  /** The names of the skills Hoot comes with, which are not the user's, as in a copy of its repository. */
  own: readonly string[]
  trash: Trash
}

/** A search for the skills of a source, and what is made of it. */
interface Search {
  /** Lets go of the program, which then deletes what it downloaded. */
  controller: AbortController
  /** The program that has what was found, once something was. */
  program: BirpcReturn<SkillsFunctions> | null
  /** What is being installed of it, which is finished first. */
  installing: Array<Promise<unknown>>
}

/** What went wrong, in a line. */
function problemOf(error: unknown): string {
  return firstLine(error instanceof Error ? error.message : String(error))
}

/** Whether a skill by that name would go in the place of this one: by its own name, or its folder's. */
function takes({ name, paths }: ListedSkill, other: string): boolean {
  const folders = [paths.claude, paths.shared].flatMap((entry) =>
    entry === null ? [] : [path.basename(entry).toLowerCase()],
  )
  return [skillFolderName(name), ...folders].includes(skillFolderName(other))
}

/** Runs what it is given one after the other, in the order it is given. */
function createQueue() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(run: () => Promise<T>): Promise<T> => {
    const turn = last.then(run)
    last = turn.catch(() => {})
    return turn
  }
}

/**
 * The skills the user has for the agents of this computer (see
 * `shared/skills`). The skills program, in a process of its own (see
 * `src/skills`), finds, installs and updates them, and lists those there
 * are, also the ones the user has added themselves; where to look for them
 * (see `skill-places`), which of the two folders a skill is in, and deleting
 * it (see `skill-folders`) is up to Hoot.
 *
 * What it answers has the skills as they are then, and the answers come in
 * the order they were made, so that the last one to come is right.
 */
export class SkillsService {
  /** The changes, and each look at the skills. Checks and updates, which take longer, run beside them. */
  private readonly queue = createQueue()
  private search: Search | null = null
  /** Where skills may be, as of the last look for that. */
  private places: Place[] = []
  /** The skills of each place as they were listed last, by its id. */
  private listed = new Map<string, ListedSkill[]>()
  /** The same, as the window got them. */
  private shown: SkillPlace[] = []
  /** The names of the skills whose source had a newer one at the last check, by their place's id. */
  private readonly outdated = new Map<string, Set<string>>()
  /** The skills installed or updated since the last check began. */
  private fresh: SkillRef[] = []
  /** The check that runs, or ran last. */
  private checking: { at: number; done: Promise<void> } | null = null

  constructor(private readonly options: SkillsServiceOptions) {}

  /** The skills there are, wherever they are now. */
  list(): Promise<SkillPlace[]> {
    return this.queue(async () => {
      const { home, projects, gitContext } = this.options
      this.places = await findPlaces(home, await projects(), await gitContext())
      return this.ask((program) => this.look(program))
    })
  }

  /** The folder of a skill, as it was listed last; `null` where it was not. */
  folderOf({ place, name }: SkillRef): string | null {
    const paths = this.listed.get(place)?.find((skill) => skill.name === name)?.paths
    return paths?.shared ?? paths?.claude ?? null
  }

  /** What a skill tells the agents that use it, in Markdown; `null` where it cannot be read. */
  async read(ref: SkillRef): Promise<string | null> {
    const folder = this.folderOf(ref)
    if (folder === null) return null
    const file = await fs.readFile(path.join(folder, 'SKILL.md'), 'utf8').catch(() => null)
    // Without its name and description on top, in YAML.
    return file && file.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trim()
  }

  /** The skills, once the sources of those listed last that can be reached were asked for newer ones. */
  async check(): Promise<SkillPlace[]> {
    if (this.checking === null || Date.now() - this.checking.at >= CHECK_AGAIN_MS) {
      this.checking = { at: Date.now(), done: this.checkNow() }
    }
    await this.checking.done
    return this.queue(() => this.ask((program) => this.look(program)))
  }

  /**
   * Looks for the skills of what the user typed (see `parseSkillSource`),
   * for `install` to install some of them, until the next search or
   * `endSearch`.
   */
  async find(text: string): Promise<FoundSkills> {
    this.endSearch()
    const search: Search = { controller: new AbortController(), program: null, installing: [] }
    this.search = search
    const { signal } = search.controller
    try {
      const { source: typed, names } = parseSkillSource(text)
      const program = startSkills(await this.program(), signal)
      const { source, page, skills } = await program.find(typed)
      signal.throwIfAborted()
      search.program = program
      const wanted = names.map((name) => name.toLowerCase())
      const isAsked = ({ name }: { name: string }) =>
        skills.length === 1 || wanted.includes('*') || wanted.includes(name.toLowerCase())
      const asked = skills.filter(isAsked)
      return {
        source,
        page,
        skills: [...asked, ...skills.filter((skill) => !isAsked(skill))],
        asked: asked.map(({ name }) => name),
      }
    } catch (error) {
      search.controller.abort()
      return { problem: problemOf(error) }
    }
  }

  /** Gives the last search up, or lets go of what it found once what is being installed of it is. */
  endSearch(): void {
    const { search } = this
    this.search = null
    if (search === null) return
    void Promise.allSettled(search.installing).then(() => search.controller.abort())
  }

  /**
   * Installs skills that the last search found in a place, but for those it
   * has: for the agents that share a folder and, for `claude`, for Claude
   * Code too.
   */
  install(names: string[], id: string, claude: boolean): Promise<SkillsChange> {
    const { search } = this
    const installed = this.change(async (program) => {
      if (!search?.program) throw new Error(messages().settings.skills.foundGone)
      const place = this.placeOf(id)
      const { skills } = await this.listIn(program, place)
      let problem: string | null = null
      const wanted = names.filter((name) => {
        const there = skills.find((skill) => takes(skill, name))
        if (there !== undefined && skillFolderName(there.name) !== skillFolderName(name)) {
          problem ??= messages().settings.skills.folderTaken(name, there.name)
        }
        return there === undefined
      })
      if (wanted.length === 0) return problem
      for (const name of wanted) this.isFresh({ place: id, name })
      await search.program.install(wanted, place, claude)
      return problem
    })
    search?.installing.push(installed)
    return installed
  }

  /** Puts a skill in one of the two folders too, or takes it out of it where it is in both. */
  setFolder({ place, name }: SkillRef, folder: SkillFolder, on: boolean): Promise<SkillsChange> {
    return this.change(async (program) => {
      const { skills, folders } = await this.listIn(program, this.placeOf(place))
      const skill = skills.find((candidate) => candidate.name === name)
      if (skill === undefined || !(await foldersApart(folders))) return null
      if (on) await addToFolder(skill, folder, folders)
      else await removeFromFolder(skill, folder, this.options.trash)
      return null
    })
  }

  /** Installs the updates of skills. */
  async update(refs: SkillRef[]): Promise<SkillsChange> {
    const problems = await eachLimited(
      this.places,
      async (place) => {
        const names = refs.filter((ref) => ref.place === place.id).map(({ name }) => name)
        // Without a name, the program would update them all.
        return names.length === 0 ? null : this.updateIn(place, names).catch(problemOf)
      },
      PLACES_AT_ONCE,
    )
    return this.change(async () => problems.find((problem) => problem !== null) ?? null)
  }

  /**
   * Moves skills to the trash, for every agent, and forgets where they came
   * from. All of them go before the program is asked for anything, which
   * takes a while to start: Hoot may be quitting, which waits only so long.
   */
  remove(refs: SkillRef[]): Promise<SkillsChange> {
    return this.change(async (program) => {
      let problem: string | null = null
      const gone = new Map<Place, string[]>()
      for (const place of this.places) {
        const names = refs.filter((ref) => ref.place === place.id).map(({ name }) => name)
        const skills = this.listed.get(place.id)?.filter(({ name }) => names.includes(name)) ?? []
        for (const skill of skills) {
          try {
            await trashSkill(skill, this.options.trash)
            if (skill.source !== null) gone.set(place, [...(gone.get(place) ?? []), skill.name])
          } catch (error) {
            problem ??= problemOf(error)
          }
        }
      }
      for (const [place, names] of gone) await program.forget(names, place)
      return problem
    })
  }

  /** Settles once the changes asked for were made. */
  settled(): Promise<void> {
    return this.queue(() => Promise.resolve())
  }

  private placeOf(id: string): Place {
    const place = this.places.find((candidate) => candidate.id === id)
    if (place === undefined) throw new Error(messages().settings.skills.folderGone)
    return place
  }

  /** The skills of a place, as the program finds them now. */
  private async listIn(program: BirpcReturn<SkillsFunctions>, place: Place) {
    return (await program.list([place]))[0]!
  }

  private async updateIn(place: Place, names: string[]): Promise<string | null> {
    const { results, failure } = await this.run(
      place,
      ['update', place.global ? '--global' : '--project', '--yes', '--json', '--', ...names],
      UPDATE_TIMEOUT_MS,
    )
    for (const { name, status } of results) {
      if (!name || status === 'failed') continue
      const skill = this.listed.get(place.id)?.find((candidate) => candidate.name === name)
      if (skill !== undefined) await refreshCopy(skill)
      this.isFresh({ place: place.id, name })
    }
    const failed = results.find(({ status }) => status === 'failed')
    return failed === undefined ? failure : problemOf(failed.error ?? failed.status)
  }

  private async checkNow(): Promise<void> {
    this.fresh = []
    const withSources = this.places.filter((place) =>
      this.listed.get(place.id)?.some((skill) => skill.source !== null),
    )
    await eachLimited(
      withSources,
      async (place) => {
        const { results, failure } = await this.run(
          place,
          ['check', place.global ? '--global' : '--project', '--json'],
          CHECK_TIMEOUT_MS,
        )
        if (failure !== null) {
          // To be checked again before long.
          this.checking = null
          return
        }
        const isFresh = (name: string) =>
          this.fresh.some((ref) => ref.place === place.id && ref.name === name)
        const outdated = results.flatMap(({ name, status }) =>
          name && status === 'outdated' && !isFresh(name) ? [name] : [],
        )
        this.outdated.set(place.id, new Set(outdated))
      },
      PLACES_AT_ONCE,
    )
  }

  /** Notes that a skill is as its source has it now, whatever a check that runs finds. */
  private isFresh(ref: SkillRef): void {
    this.outdated.get(ref.place)?.delete(ref.name)
    this.fresh.push(ref)
  }

  private async program(): Promise<SkillsProgram> {
    const { script, home, env } = this.options
    return { script, home, env: await env() }
  }

  /** Starts the program, to be asked for something. */
  private async ask<T>(ask: (program: BirpcReturn<SkillsFunctions>) => Promise<T>): Promise<T> {
    const asking = new AbortController()
    const program = startSkills(await this.program(), asking.signal)
    try {
      return await ask(program)
    } finally {
      asking.abort()
    }
  }

  /** Runs the program's command line in a place, which prints what it did about each skill. */
  private async run(
    place: Place,
    args: string[],
    timeoutMs: number,
  ): Promise<{ results: z.infer<typeof commandResults>; failure: string | null }> {
    const result = await runSkillsCommand(await this.program(), args, place.path, timeoutMs)
    try {
      return { results: commandResults.parse(JSON.parse(result.stdout)), failure: null }
    } catch {
      const { timedOut, ended } = messages().settings.skills
      const failure = result.timedOut
        ? timedOut
        : (result.error?.message ?? (result.output.trim() || ended(result.code)))
      return { results: [], failure: firstLine(failure) }
    }
  }

  /** The skills the program lists, for the window: of a folder in a project only where it has some. */
  private async look(program: BirpcReturn<SkillsFunctions>): Promise<SkillPlace[]> {
    const lists = await program.list(this.places)
    const listedNow = new Map<string, ListedSkill[]>()
    const places = await Promise.all(
      this.places.map(async ({ id, project, folder }, index): Promise<SkillPlace> => {
        const { skills, folders } = lists[index]!
        const listed = skills
          .filter(({ name }) => project === null || !this.options.own.includes(name))
          .toSorted((one, other) => one.name.localeCompare(other.name))
        listedNow.set(id, listed)
        return {
          id,
          project,
          folder,
          apart: await foldersApart(folders),
          skills: listed.map(({ paths, ...skill }) => ({
            ...skill,
            folders: { claude: paths.claude !== null, shared: paths.shared !== null },
            outdated: this.outdated.get(id)?.has(skill.name) === true,
          })),
        }
      }),
    )
    this.listed = listedNow
    this.shown = places.filter(({ folder, skills }) => folder === '' || skills.length > 0)
    return this.shown
  }

  /** Makes a change, of which `make` returns what went wrong, or `null`. */
  private change(
    make: (program: BirpcReturn<SkillsFunctions>) => Promise<string | null>,
  ): Promise<SkillsChange> {
    return this.queue(async () => {
      let problem: string | null = null
      try {
        return await this.ask(async (program) => {
          problem = await make(program).catch(problemOf)
          return { places: await this.look(program), problem }
        })
      } catch (error) {
        // The program ended: the skills stay as they were seen last.
        return { places: this.shown, problem: problem ?? problemOf(error) }
      }
    })
  }
}

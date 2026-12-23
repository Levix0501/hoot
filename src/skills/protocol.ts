/**
 * What the main process asks of the process that runs the skills program
 * (`src/skills`), through birpc over the channel Node.js opens to a process
 * it starts.
 */
import type { SkillFolder } from '../shared/skills'

/**
 * The argument that has the process be the program's command line, with the
 * arguments after it, instead of answering the main process.
 */
export const COMMAND_LINE = 'command-line'

/** The folder whose skills are meant: a project's, or one in it, or the user's home for those of every project. */
export interface SkillsRoot {
  path: string
  global: boolean
}

/** A skill the user has, as the program finds it. */
export interface ListedSkill {
  name: string
  description: string
  source: string | null
  page: string | null
  /** Where it is in each of the folders agents look in; `null` where it is not. */
  paths: Record<SkillFolder, string | null>
}

export interface SkillsList {
  skills: ListedSkill[]
  /** The folders agents look in themselves, which may not be there yet. */
  folders: Record<SkillFolder, string>
}

/** A source the program has looked for skills in, and those it has. */
export interface SkillsSource {
  source: string
  page: string | null
  skills: Array<Pick<ListedSkill, 'name' | 'description'>>
}

export interface SkillsFunctions {
  /** The skills of each of the folders. */
  list(roots: SkillsRoot[]): Promise<SkillsList[]>
  /**
   * Looks for the skills of a source and keeps what it downloaded of them,
   * for `install`, until the process ends.
   */
  find(source: string): Promise<SkillsSource>
  /**
   * Installs skills of the source found last in the shared folder and, for
   * `claude`, in Claude Code's too.
   */
  install(names: string[], root: SkillsRoot, claude: boolean): Promise<void>
  /** Forgets where skills came from, once their folders are gone, and deletes what other agents had of them. */
  forget(names: string[], root: SkillsRoot): Promise<void>
}

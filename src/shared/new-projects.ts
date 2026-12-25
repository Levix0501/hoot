import type { ProjectIcon } from './project-icons'

/** Where the folder of a new project comes from. */
export type ProjectSource =
  /** A folder of this computer's, by its root as `ChosenFolder` gives it. */
  | { kind: 'folder'; path: string }
  /**
   * A Git repository, by its address, which is cloned into a new folder in
   * `parent`, or in the one Hoot takes when that is `null` (see `CloneFolder`).
   */
  | { kind: 'repository'; address: string; parent: string | null }

export interface CreateProjectRequest {
  /** The name typed for it; blank for its folder's. */
  name: string
  /** The icon picked for it; `null` for none. */
  icon: ProjectIcon | null
  source: ProjectSource
}

/** A folder the user chose in the system's dialog for a new project. */
export type ChosenFolder =
  | {
      kind: 'chosen'
      /** The root of the project it makes: its own path, or that of the repository it is in. */
      path: string
      /** The folder that one is in, as shown before its name: `~/code/`. */
      shownParent: string
      name: string
    }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

/** Where a repository would be cloned to. */
export interface CloneFolder {
  /** The folder the new one is made in. */
  parent: string
  /** The same, as shown before the new one's name: `~/code/`. */
  shownParent: string
  /** The new folder's name; `null` while the address stands for no repository. */
  name: string | null
}

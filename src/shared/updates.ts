/**
 * Where Hoot is with a newer version of itself, which only a Hoot installed
 * from a release looks for, among the releases published on GitHub:
 *
 * - `none`: no newer version is known, or Hoot does not look for one.
 * - `available`: a newer version is out, and waits for the user to ask for it:
 *   newer versions do not download by themselves, or downloading this one
 *   failed.
 * - `downloading`: it is downloading; `percent` says how much has arrived,
 *   from 0 to 100, and `replacing` whether it takes the place of an earlier
 *   one, which was downloaded before.
 * - `downloaded`: it waits for Hoot to restart into it.
 * - `restarting`: Hoot is quitting to install it, and opens again with it.
 */
export type UpdateState =
  | { kind: 'none' }
  | { kind: 'available'; version: string }
  | { kind: 'downloading'; version: string; percent: number; replacing: boolean }
  | { kind: 'downloaded'; version: string }
  | { kind: 'restarting'; version: string }

/**
 * How Hoot's latest look for a newer version went:
 *
 * - `unsupported`: this Hoot does not look for one, as it was built from
 *   source.
 * - `idle`: it has not looked yet.
 * - `checking`: it is looking.
 * - `finished`: the latest look ended, with or without a newer version found.
 * - `failed`: the latest look failed; `message` is the error in full, which
 *   can run over many lines.
 */
export type UpdateCheck =
  | { kind: 'unsupported' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'finished' }
  | { kind: 'failed'; message: string }

/** Everything the window shows of Hoot's updates. */
export interface UpdateStatus {
  state: UpdateState
  check: UpdateCheck
  /**
   * Whether the user asked for the update: Hoot looks for the newest version,
   * downloads it unless it has, and then restarts into it.
   */
  asked: boolean
  /** Whether newer versions download by themselves, as the user set it. */
  automatic: boolean
}

/**
 * What the update button at the foot of the sidebar is for:
 *
 * - `update`: a click downloads the newer version and restarts Hoot into it.
 * - `restart`: a click restarts Hoot into the version downloaded, or into the
 *   one taking its place.
 * - `checking`, `downloading`, `restarting`: what Hoot is doing since the
 *   click.
 */
export type UpdateButtonState = 'update' | 'restart' | 'checking' | 'downloading' | 'restarting'

/**
 * What the update button is for, or `null` while there is none: a version
 * that downloads by itself has one only once Hoot can restart into it.
 */
export function updateButtonState({ state, asked }: UpdateStatus): UpdateButtonState | null {
  switch (state.kind) {
    case 'none':
      return null
    // Asked for, the newest version is looked for first.
    case 'available':
      return asked ? 'checking' : 'update'
    case 'downloaded':
      return asked ? 'checking' : 'restart'
    case 'downloading':
      if (asked) return 'downloading'
      return state.replacing ? 'restart' : null
    case 'restarting':
      return 'restarting'
  }
}

/** The first line of an error message: what comes before its first line break. */
export function firstLine(message: string): string {
  return message.split(/\r?\n/, 1)[0] ?? ''
}

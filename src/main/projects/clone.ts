import { spawn } from 'node:child_process'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { messages } from '../../shared/i18n/messages'
import { endProcessTree } from '../agents/processes'
import type { GitContext } from '../worktrees/repositories'

/** The steps of a clone, as `git clone --progress` names them, and how far along it is as each begins and ends, in percent. */
const STEPS: Readonly<Record<string, readonly [from: number, to: number]>> = {
  'Counting objects': [0, 5],
  'Compressing objects': [5, 10],
  'Receiving objects': [10, 80],
  'Resolving deltas': [80, 95],
  'Updating files': [95, 100],
}

const PROGRESS = /^(?:remote: )?([A-Z][a-z]+ [a-z]+): +(\d+)%/

/** What Git says when a repository is not there, or is private: sites do not tell which. */
const NO_ACCESS =
  /could not read (Username|Password)|Authentication failed|Repository not found|repository '.*' not found|does not appear to be a git repository|Permission denied \(publickey/i

/** What Git adds below whatever ended a connection. */
const CONNECTION_ENDED =
  /\nfatal: Could not read from remote repository\.\nPlease make sure you have the correct access rights\nand the repository exists\.$/

/** A `git clone` under way. */
export interface Clone {
  /** Settles once it has ended: with why it failed, or `null` when it did not. */
  ended: Promise<string | null>
  /** Ends it, with the programs it runs. */
  stop(): void
}

/** Starts to clone a repository into an empty folder, and tells how far along it is, in percent. */
export function startClone(
  context: GitContext,
  url: string,
  folder: string,
  onProgress: (percent: number) => void,
): Clone {
  const child = spawn(context.git, ['clone', '--progress', '--', url, folder], {
    cwd: path.dirname(folder),
    env: context.env,
    stdio: ['ignore', 'ignore', 'pipe'],
    // Apart from any terminal Hoot was started in, where SSH would ask for a
    // password, and in a process group of its own, which stopping it ends.
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  const said: string[] = []
  let percent = 0
  const read = (line: string) => {
    const progress = PROGRESS.exec(line)
    if (progress === null) {
      if (!/^(Cloning into |remote: (Enumerating|Total) )/.test(line)) said.push(line)
      return
    }
    const step = STEPS[progress[1]!]
    if (step === undefined) return
    const now = Math.floor(step[0] + ((step[1] - step[0]) * Number(progress[2])) / 100)
    if (now <= percent) return
    percent = now
    onProgress(percent)
  }
  const decoder = new StringDecoder('utf8')
  let rest = ''
  child.stderr.on('data', (chunk: Buffer) => {
    // Progress is written over itself, each time after a carriage return.
    const lines = (rest + decoder.write(chunk)).split(/[\r\n]+/)
    rest = lines.pop()!
    lines.forEach(read)
  })
  const ended = new Promise<string | null>((resolve) => {
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code) => {
      if (rest !== '') read(rest)
      if (code === 0) return resolve(null)
      const message = said.join('\n').trim().replace(CONNECTION_ENDED, '')
      if (NO_ACCESS.test(message)) return resolve(messages().projects.new.noAccess)
      resolve(message || messages().git.exited(code ?? -1))
    })
  })
  return { ended, stop: () => endProcessTree(child) }
}

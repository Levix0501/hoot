import { spawn } from 'node:child_process'
import { createBirpc, type BirpcReturn } from 'birpc'
import { deserializeRpcMessage } from '../../pty-host/rpc-errors'
import { messages } from '../../shared/i18n/messages'
import { COMMAND_LINE, type SkillsFunctions } from '../../skills/protocol'
import { runCommand, type CommandResult } from '../agents/processes'
import { removeEnvVariable, setEnvVariable, type Env } from '../env/env'

/** What runs the skills program (`src/skills`). */
export interface SkillsProgram {
  /** Its script, which Hoot's own executable runs as Node.js. */
  script: string
  /** The user's home folder. */
  home: string
  /** The environment of the user's login shell, which has the Git they use. */
  env: Env
}

/** The environment the program runs in. */
function programEnvironment(login: Env): Env {
  const env = { ...login }
  // Options for the user's own Node.js are not Hoot's.
  removeEnvVariable(env, 'NODE_OPTIONS')
  setEnvVariable(env, 'ELECTRON_RUN_AS_NODE', '1')
  // Node.js goes past the proxy the environment names unless told to.
  setEnvVariable(env, 'NODE_USE_ENV_PROXY', '1')
  // The program reports what is installed to its makers unless told not to.
  setEnvVariable(env, 'DISABLE_TELEMETRY', '1')
  // The user's settings for the command are for when they run it themselves.
  setEnvVariable(env, 'SKILLS_NO_CONFIG', '1')
  // On Windows, the Git it runs is the user's, not a program of that name in a project it runs in.
  setEnvVariable(env, 'NoDefaultCurrentDirectoryInExePath', '1')
  return env
}

/** Runs the program's command line in a folder, to its end. */
export function runSkillsCommand(
  { script, env }: SkillsProgram,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<CommandResult> {
  return runCommand(
    {
      file: process.execPath,
      args: [script, COMMAND_LINE, ...args],
      env: programEnvironment(env),
      cwd,
    },
    timeoutMs,
  )
}

/**
 * Starts the program to be asked one thing after another, until `signal`
 * lets go of it: it then finishes what it is doing, but for a search, and
 * ends, as it also does when Hoot ends. Calls still waiting for an answer
 * then are rejected, as they are when it ends of itself.
 */
export function startSkills(
  { script, home, env }: SkillsProgram,
  signal: AbortSignal,
): BirpcReturn<SkillsFunctions> {
  signal.throwIfAborted()
  const child = spawn(process.execPath, [script], {
    cwd: home,
    env: programEnvironment(env),
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    windowsHide: true,
  })
  const skills = createBirpc<SkillsFunctions>(
    {},
    {
      post: (message) => void child.send(message),
      on: (handler) => void child.on('message', handler),
      deserialize: deserializeRpcMessage,
      // A download takes as long as it takes; the user can give it up.
      timeout: -1,
    },
  )
  const end = (reason: Error) => {
    if (!skills.$closed) skills.$close(reason)
  }
  // One it cannot start with, and then one for each message it cannot be sent.
  child.on('error', end)
  child.once('exit', (code) => end(new Error(messages().settings.skills.ended(code))))
  signal.addEventListener('abort', () => {
    end(new Error('No longer needed.'))
    if (child.connected) child.disconnect()
  })
  return skills
}

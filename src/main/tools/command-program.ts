import fs from 'node:fs/promises'
import path from 'node:path'
import readCmdShim from 'read-cmd-shim'
import which from 'which'
import { messages } from '../../shared/i18n/messages'
import type { Env } from '../env/env'
import { findCommand } from './find-command'

/** What runs a command: a program, and the arguments that go before the command's own. */
export interface CommandProgram {
  file: string
  args: string[]
}

/** On Windows, a file that runs as a program of its own. */
const PROGRAM_FILE = /\.(com|exe)$/i

/** On Windows, a batch file for cmd.exe, such as the shim npm or pnpm makes for a command. */
const CMD_FILE = /\.cmd$/i

/**
 * The file that a shim of npm or pnpm points to, or `null` when the file is
 * no such shim. read-cmd-shim knows a shim by its extension spelled `.cmd`,
 * which `which` spells as PATHEXT does, usually `.CMD`. Two batch files are
 * of a kind read-cmd-shim does not know: npm's own command, which the Node.js
 * installer writes, runs the npm-cli.js beside it, and Pi's, which Pi's
 * official installer writes, the pi-launcher.js beside it.
 */
async function shimTarget(shim: string): Promise<string | null> {
  const cmd = shim.replace(CMD_FILE, '.cmd')
  try {
    const target = await readCmdShim(cmd)
    // Named relative to the shim's folder, with `\` between folders.
    return path.resolve(path.dirname(shim), ...target.split('\\'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOTASHIM') throw error
  }
  const folder = path.dirname(shim)
  const script = {
    'npm.cmd': path.join(folder, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    'pi.cmd': path.join(folder, 'pi-launcher.js'),
  }[path.basename(cmd).toLowerCase()]
  if (script === undefined) return null
  return (await fs.stat(script).catch(() => null))?.isFile() ? script : null
}

/**
 * The file that decides how a command was installed, and which runs what the
 * command runs: on Windows, the file a batch file of npm or pnpm points to,
 * where its package lives; elsewhere, and for a command that is no such batch
 * file, the command itself. A batch file that cannot be read counts as a
 * command of its own, so that reading how it was installed never fails.
 */
export async function commandTarget(
  command: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  if (platform !== 'win32' || !CMD_FILE.test(command)) return command
  try {
    return (await shimTarget(command)) ?? command
  } catch {
    return command
  }
}

/**
 * What runs a command found on PATH, with nothing in between that reads its
 * arguments. Outside Windows, the command itself. On Windows, a program runs
 * as it is, but the command of a package installed with npm or pnpm is a
 * batch file, which Windows would run with cmd.exe: that would end an
 * argument at its first line break, and take `&`, `|`, `%` or `^` in one for
 * its own. What the batch file points to runs instead, as the batch file
 * would run it: a program as it is; a script with the `node.exe` next to the
 * batch file, if there is one, or else the first on PATH.
 */
export async function commandProgram(
  command: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
): Promise<CommandProgram> {
  if (platform !== 'win32' || PROGRAM_FILE.test(command)) return { file: command, args: [] }
  const target = await commandTarget(command, platform)
  if (target === command) {
    throw new Error(messages().agents.programs.unknown(command))
  }
  if (PROGRAM_FILE.test(target)) return { file: target, args: [] }
  const node =
    (await which(path.join(path.dirname(command), 'node.exe'), { nothrow: true })) ??
    (await findCommand('node.exe', env))
  if (node === null) throw new Error(messages().agents.programs.nodeNotOnPath(target))
  return { file: node, args: [target] }
}

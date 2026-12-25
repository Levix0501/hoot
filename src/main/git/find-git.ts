import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { envVariable, type Env } from '../env/env'
import { findCommand } from '../tools/find-command'

/** The git every Mac has, which only runs the one of Apple's developer tools. */
const SYSTEM_GIT = '/usr/bin/git'

/** The variables that name the folders the installers of Git for Windows put it in. */
const PROGRAM_FOLDERS = ['ProgramW6432', 'ProgramFiles', 'ProgramFiles(x86)']

export interface GitLookup {
  /** The environments whose PATH is searched, in order. */
  envs: readonly Env[]
  platform?: NodeJS.Platform
  /** Looks git up on the PATH of an environment. */
  onPath?: (env: Env) => Promise<string | null>
  isFile?: (file: string) => Promise<boolean>
  /** Whether Apple's developer tools are installed. */
  developerTools?: () => Promise<boolean>
}

/**
 * Where git is, or `null` when it is not installed: on PATH, or else where
 * the system has it, which on Windows is found without PATH, as that is what
 * it was when Hoot started and lacks a Git installed since.
 *
 * On a Mac without Apple's developer tools, the git there is runs nothing and
 * has macOS offer to install them each time, so it is not given, nor run to
 * find out.
 */
export async function findGit({
  envs,
  platform = process.platform,
  onPath = (env) => findCommand('git', env),
  isFile = (file) =>
    fs.stat(file).then(
      (stats) => stats.isFile(),
      () => false,
    ),
  developerTools = hasDeveloperTools,
}: GitLookup): Promise<string | null> {
  let tools: Promise<boolean> | null = null
  const runs = async (file: string) =>
    platform !== 'darwin' || file !== SYSTEM_GIT || (await (tools ??= developerTools()))
  for (const env of envs) {
    const found = await onPath(env)
    if (found !== null && (await runs(found))) return found
  }
  const places = platform === 'win32' ? windowsPlaces(envs, platform) : [SYSTEM_GIT]
  for (const place of places) if ((await isFile(place)) && (await runs(place))) return place
  return null
}

/** Where the installers of Git for Windows put git: for every user, or for this one alone. */
function windowsPlaces(envs: readonly Env[], platform: NodeJS.Platform): string[] {
  const { join } = path.win32
  return envs.flatMap((env) => {
    const own = envVariable(env, 'LOCALAPPDATA', platform)
    return [
      ...PROGRAM_FOLDERS.flatMap((name) => envVariable(env, name, platform) ?? []),
      ...(own ? [join(own, 'Programs')] : []),
    ].map((folder) => join(folder, 'Git', 'cmd', 'git.exe'))
  })
}

/** Set once Apple's developer tools were found, which then stay. */
let developerToolsFound = false

/** Asks macOS whether Apple's developer tools are installed, without offering to install them. */
async function hasDeveloperTools(): Promise<boolean> {
  developerToolsFound ||= await new Promise<boolean>((resolve) => {
    // It exits with 2 when there are none.
    execFile('/usr/bin/xcode-select', ['-p'], (error) => resolve(error?.code !== 2))
  })
  return developerToolsFound
}

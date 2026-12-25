import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Env } from '../env/env'
import { findGit, type GitLookup } from './find-git'

/** Looks up a computer where these PATHs lead to a git, and these files are there. */
function lookUp(
  computer: { onPath?: Record<string, string>; files?: string[]; tools?: boolean },
  options: Partial<GitLookup> & Pick<GitLookup, 'platform'>,
) {
  const developerTools = vi.fn<() => Promise<boolean>>(async () => computer.tools ?? true)
  const found = findGit({
    envs: [{ PATH: 'login' }, { PATH: 'own' }],
    onPath: async (env: Env) => computer.onPath?.[env.PATH ?? ''] ?? null,
    isFile: async (file) => computer.files?.includes(file) ?? false,
    developerTools,
    ...options,
  })
  return { found, developerTools }
}

describe('findGit', () => {
  it('takes the git on the PATH of the first environment that has one', async () => {
    const onPath = { login: '/opt/homebrew/bin/git', own: '/usr/local/bin/git' }
    const both = lookUp({ onPath }, { platform: 'darwin' })
    expect(await both.found).toBe('/opt/homebrew/bin/git')
    // One of the user's own needs no developer tools.
    expect(both.developerTools).not.toHaveBeenCalled()
    const own = lookUp({ onPath: { own: onPath.own } }, { platform: 'darwin' })
    expect(await own.found).toBe('/usr/local/bin/git')
  })

  it("takes a Mac's own git only with Apple's developer tools, without which it runs nothing", async () => {
    const files = ['/usr/bin/git']
    const onPath = { login: '/usr/bin/git', own: '/usr/bin/git' }
    expect(await lookUp({ onPath, files }, { platform: 'darwin' }).found).toBe('/usr/bin/git')
    // Also where no PATH leads to it.
    expect(await lookUp({ files }, { platform: 'darwin' }).found).toBe('/usr/bin/git')

    const without = lookUp({ onPath, files, tools: false }, { platform: 'darwin' })
    expect(await without.found).toBeNull()
    // It is asked for once, not for every place that has it.
    expect(without.developerTools).toHaveBeenCalledTimes(1)
    const another = { ...onPath, own: '/usr/local/bin/git' }
    expect(
      await lookUp({ onPath: another, files, tools: false }, { platform: 'darwin' }).found,
    ).toBe('/usr/local/bin/git')
  })

  it('looks where Git for Windows installs, also for one user, with a PATH that lacks it', async () => {
    // As Windows writes the names, and in another case.
    const envs = [
      {
        ProgramFiles: 'C:\\Program Files',
        'ProgramFiles(x86)': 'C:\\Program Files (x86)',
        localappdata: 'C:\\Users\\me\\AppData\\Local',
      },
    ]
    const forAll = 'C:\\Program Files\\Git\\cmd\\git.exe'
    const forMe = 'C:\\Users\\me\\AppData\\Local\\Programs\\Git\\cmd\\git.exe'
    const windows = { envs, platform: 'win32' as const }
    expect(await lookUp({ files: [forMe, forAll] }, windows).found).toBe(forAll)
    expect(await lookUp({ files: [forMe] }, windows).found).toBe(forMe)
    expect(await lookUp({}, windows).found).toBeNull()
  })

  it('finds the git of this computer', async () => {
    const found = await findGit({ envs: [process.env as Env] })
    expect(path.basename(found!).toLowerCase()).toMatch(/^git(\.exe)?$/)
  })
})

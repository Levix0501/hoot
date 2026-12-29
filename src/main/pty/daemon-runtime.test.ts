import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import {
  daemonRuntimeKey,
  prepareDaemonRuntime,
  pruneStaleDaemonRuntimes,
  STAGED_WINDOWS_DAEMON_EXE,
  unpackedDistPath,
  type DaemonRuntimeOptions,
} from './daemon-runtime'

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-daemon-runtime-'))
})

afterEach(async () => {
  await removeTestFolder(root)
})

describe('unpackedDistPath', () => {
  it('rewrites app.asar to app.asar.unpacked when packaged', () => {
    expect(
      unpackedDistPath(
        '/Applications/Hoot.app/Contents/Resources/app.asar/dist-electron/main',
        '../pty-host/index.js',
        true,
        'darwin',
      ),
    ).toBe(
      '/Applications/Hoot.app/Contents/Resources/app.asar.unpacked/dist-electron/pty-host/index.js',
    )
    expect(
      unpackedDistPath('/repo/dist-electron/main', '../pty-host/index.js', false, 'darwin'),
    ).toBe('/repo/dist-electron/pty-host/index.js')
  })
})

describe('prepareDaemonRuntime', () => {
  it('runs directly in place on macOS and in unpackaged development mode', async () => {
    const macOptions: DaemonRuntimeOptions = {
      userData: path.join(root, 'userData'),
      packaged: true,
      appVersion: '0.1.0',
      executable: '/Applications/Hoot.app/Contents/MacOS/Hoot',
      resourcesPath: '/Applications/Hoot.app/Contents/Resources',
      appPath: '/Applications/Hoot.app/Contents/Resources/app.asar',
      mainDirectory: '/Applications/Hoot.app/Contents/Resources/app.asar/dist-electron/main',
      platform: 'darwin',
    }
    expect(daemonRuntimeKey(macOptions)).toBeNull()
    const mac = await prepareDaemonRuntime(macOptions)
    expect(mac.runtimeKey).toBeNull()
    expect(mac.executable).toBe('/Applications/Hoot.app/Contents/MacOS/Hoot')
    expect(mac.stagedResources).toBeUndefined()

    const devOptions: DaemonRuntimeOptions = {
      userData: path.join(root, 'userData'),
      packaged: false,
      appVersion: '0.1.0',
      executable: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
      resourcesPath: 'C:\\repo\\resources',
      appPath: 'C:\\repo',
      mainDirectory: 'C:\\repo\\dist-electron\\main',
      platform: 'win32',
    }
    expect(daemonRuntimeKey(devOptions)).toBeNull()
    const dev = await prepareDaemonRuntime(devOptions)
    expect(dev.runtimeKey).toBeNull()
    expect(dev.stagedResources).toBeUndefined()
    expect(fs.existsSync(path.join(root, 'userData'))).toBe(false)
  })
})

// The install folder below has Windows paths, as `unpackedDistPath` makes them.
describe.runIf(process.platform === 'win32')('prepareDaemonRuntime on packaged Windows', () => {
  let installDir: string
  let userData: string
  let options: DaemonRuntimeOptions

  beforeEach(() => {
    installDir = path.join(root, 'Programs', 'Hoot')
    const resourcesPath = path.join(installDir, 'resources')
    const unpacked = path.join(resourcesPath, 'app.asar.unpacked')
    userData = path.join(root, 'AppData', 'Hoot')
    const nodePty = path.join(unpacked, 'node_modules', 'node-pty')
    const files: Record<string, string> = {
      [path.join(installDir, 'Hoot.exe')]: 'fake-exe',
      [path.join(installDir, 'ffmpeg.dll')]: 'fake-ffmpeg',
      [path.join(installDir, 'icudtl.dat')]: 'fake-icu',
      [path.join(unpacked, 'dist-electron', 'pty-host', 'index.js')]: '// pty host',
      [path.join(unpacked, 'dist-electron', 'cli', 'index.js')]: '// cli',
      [path.join(unpacked, 'dist-electron', 'acp', 'index.mjs')]: '// acp',
      [path.join(nodePty, 'package.json')]: '{}',
      [path.join(nodePty, 'lib', 'index.js')]: '',
      [path.join(nodePty, 'prebuilds', 'win32-x64', 'conpty', 'OpenConsole.exe')]: 'console',
      [path.join(nodePty, 'prebuilds', 'darwin-arm64', 'pty.node')]: 'mac-only',
      [path.join(resourcesPath, 'bin', 'hoot.cmd')]: '@echo off',
      [path.join(resourcesPath, 'opencode-plugin', 'tui.ts')]: '',
      [path.join(resourcesPath, 'pi-extension', 'hoot.ts')]: '// pi',
      [path.join(resourcesPath, 'deepseek-plugin', 'hoot.ts')]: '// deepseek',
      [path.join(resourcesPath, 'antigravity-hooks', 'hooks.json')]: '{}',
    }
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content)
    }
    options = {
      userData,
      packaged: true,
      appVersion: '0.1.0-alpha.44',
      executable: path.join(installDir, 'Hoot.exe'),
      resourcesPath,
      appPath: path.join(resourcesPath, 'app.asar'),
      mainDirectory: path.join(resourcesPath, 'app.asar', 'dist-electron', 'main'),
      platform: 'win32',
      arch: 'x64',
    }
  })

  const runtimeFolders = () => fs.readdirSync(path.join(userData, 'pty-host-runtime')).toSorted()

  it('stages a runtime outside the install folder, under the key of this build', async () => {
    const key = daemonRuntimeKey(options)
    expect(key).toMatch(/^v0\.1\.0-alpha\.44-[0-9a-f]{12}$/)
    const runtime = await prepareDaemonRuntime(options)

    expect(runtime.runtimeKey).toBe(key)
    expect(path.basename(runtime.executable)).toBe(STAGED_WINDOWS_DAEMON_EXE)
    expect(runtime.executable.startsWith(userData)).toBe(true)
    expect(fs.readFileSync(runtime.executable, 'utf8')).toBe('fake-exe')
    expect(fs.existsSync(runtime.modulePath)).toBe(true)
    const stagedNodePty = path.join(path.dirname(runtime.modulePath), 'node_modules', 'node-pty')
    expect(
      fs.existsSync(
        path.join(stagedNodePty, 'prebuilds', 'win32-x64', 'conpty', 'OpenConsole.exe'),
      ),
    ).toBe(true)
    // Prebuilds of other systems are left out.
    expect(fs.existsSync(path.join(stagedNodePty, 'prebuilds', 'darwin-arm64'))).toBe(false)
    expect(runtime.stagedResources?.node).toBe(runtime.executable)
    expect(fs.existsSync(runtime.stagedResources!.cliScript)).toBe(true)
    expect(fs.existsSync(path.join(runtime.stagedResources!.binDirectory, 'hoot.cmd'))).toBe(true)
    expect(fs.existsSync(path.join(runtime.stagedResources!.antigravityHooks, 'hooks.json'))).toBe(
      true,
    )
    expect(fs.readFileSync(runtime.stagedResources!.piExtension, 'utf8')).toBe('// pi')
    expect(fs.readFileSync(runtime.stagedResources!.acpProgram, 'utf8')).toBe('// acp')
    const { deepSeekPlugin } = runtime.stagedResources!
    expect(fs.readFileSync(path.join(deepSeekPlugin, 'hoot.ts'), 'utf8')).toBe('// deepseek')
    // Only the complete copy is left.
    expect(runtimeFolders()).toEqual([key])
  })

  it('takes a complete copy as it is, and stages a new build under a key of its own', async () => {
    const first = await prepareDaemonRuntime(options)
    fs.writeFileSync(path.join(path.dirname(first.modulePath), 'index.js'), '// kept')
    const again = await prepareDaemonRuntime(options)
    expect(again).toEqual(first)
    expect(fs.readFileSync(again.modulePath, 'utf8')).toBe('// kept')

    // An update replaces the executable.
    fs.writeFileSync(options.executable, 'fake-exe, newer')
    const updated = await prepareDaemonRuntime(options)
    expect(updated.runtimeKey).not.toBe(first.runtimeKey)
    expect(fs.readFileSync(updated.executable, 'utf8')).toBe('fake-exe, newer')
    expect(runtimeFolders()).toEqual([first.runtimeKey, updated.runtimeKey].toSorted())
  })

  it('replaces a copy a removal stopped half way through', async () => {
    const key = daemonRuntimeKey(options)!
    const half = path.join(userData, 'pty-host-runtime', key)
    fs.mkdirSync(path.join(half, 'cli'), { recursive: true })
    fs.writeFileSync(path.join(half, 'cli', 'index.js'), '// left over')

    const runtime = await prepareDaemonRuntime(options)
    expect(fs.existsSync(runtime.executable)).toBe(true)
    expect(fs.readFileSync(runtime.stagedResources!.cliScript, 'utf8')).toBe('// cli')
    expect(runtimeFolders()).toEqual([key])
  })

  it('runs in place when it cannot stage', async () => {
    fs.rmSync(options.executable)
    const runtime = await prepareDaemonRuntime(options)
    expect(runtime).toMatchObject({
      executable: options.executable,
      runtimeKey: null,
    })
    expect(runtime.stagedResources).toBeUndefined()
    // No half copy is left.
    expect(runtimeFolders()).toEqual([])
  })
})

const runtimeRoot = () => path.join(root, 'pty-host-runtime')

/** A staged runtime named `name`, with an executable and a script. */
const stage = (name: string) => {
  const folder = path.join(runtimeRoot(), name)
  fs.mkdirSync(path.join(folder, 'cli'), { recursive: true })
  fs.writeFileSync(path.join(folder, STAGED_WINDOWS_DAEMON_EXE), 'fake-exe')
  fs.writeFileSync(path.join(folder, 'cli', 'index.js'), '// cli')
  return folder
}

describe('pruneStaleDaemonRuntimes', () => {
  it('removes the runtimes no key keeps, but not the one being staged by this Hoot', async () => {
    stage('v1-old')
    stage('v2-session')
    stage('v3-current')
    stage(`v3-current.tmp-${process.pid}`)
    stage('v3-current.tmp-1')
    await pruneStaleDaemonRuntimes(root, ['v3-current', 'v2-session', null, undefined])
    expect(fs.readdirSync(runtimeRoot()).toSorted()).toEqual(
      ['v2-session', 'v3-current', `v3-current.tmp-${process.pid}`].toSorted(),
    )
  })

  it('does nothing without runtimes', async () => {
    await expect(pruneStaleDaemonRuntimes(root, [])).resolves.toBeUndefined()
  })

  // Elsewhere a running executable can be deleted.
  it.runIf(process.platform === 'win32')(
    'leaves a runtime whole while its executable runs',
    async () => {
      const folder = stage('v1-running')
      const exe = path.join(folder, STAGED_WINDOWS_DAEMON_EXE)
      fs.copyFileSync(process.execPath, exe)
      const running = spawn(exe, ['-e', 'setTimeout(() => {}, 30_000)'], {
        stdio: 'ignore',
      })
      try {
        await once(running, 'spawn')
        await pruneStaleDaemonRuntimes(root, [])
        expect(fs.existsSync(exe)).toBe(true)
        expect(fs.existsSync(path.join(folder, 'cli', 'index.js'))).toBe(true)
      } finally {
        running.kill()
        await once(running, 'exit')
      }
      await pruneStaleDaemonRuntimes(root, [])
      expect(fs.existsSync(folder)).toBe(false)
    },
    30_000,
  )
})

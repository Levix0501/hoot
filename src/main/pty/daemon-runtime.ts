import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/** Minimal Electron runtime files required on Windows for `ELECTRON_RUN_AS_NODE=1`. */
const WINDOWS_RUNTIME_FILES = [
  'ffmpeg.dll',
  'icudtl.dat',
  'v8_context_snapshot.bin',
  'snapshot_blob.bin',
] as const

/**
 * Executable name used for the staged daemon on Windows: distinct from
 * `Hoot.exe` so NSIS's fallback `taskkill /IM Hoot.exe` cannot terminate live
 * background sessions during an update.
 */
export const STAGED_WINDOWS_DAEMON_EXE = 'hoot-pty-host.exe'

/** Hoot's program for agents without a terminal of their own (see src/acp), from the main process's folder. */
export const ACP_PROGRAM = '../acp/index.mjs'

const RUNTIME_DIR_NAME = 'pty-host-runtime'
const READY_SENTINEL = '.ready'
/** What follows a runtime's key in the name of the folder it is staged in, before the pid. */
const STAGING_SUFFIX = '.tmp-'

export interface DaemonRuntimeOptions {
  userData: string
  packaged: boolean
  appVersion: string
  executable: string
  resourcesPath: string
  appPath: string
  mainDirectory: string
  platform?: NodeJS.Platform
  arch?: string
}

export interface StagedResources {
  binDirectory: string
  node: string
  cliScript: string
  openCodePlugin: string
  /** The file of the extension Hoot gives Pi (see `piExtensionFile`). */
  piExtension: string
  /** The folder of what Hoot gives DeepSeek Harness (see `deepSeekPluginFolder`). */
  deepSeekPlugin: string
  acpProgram: string
  antigravityHooks: string
}

export interface DaemonRuntime {
  executable: string
  modulePath: string
  /** Whether `ELECTRON_RUN_AS_NODE=1` must be set when spawning `executable`. */
  runAsNode: boolean
  /** Versioned directory key when staged outside the install folder; `null` elsewhere. */
  runtimeKey: string | null
  /** Staged copies of Hoot's session resources so Windows updates hold zero locks on `$INSTDIR`. */
  stagedResources?: StagedResources
}

/**
 * Resolves the unpacked path of a file built under `dist-electron/`. In a
 * packaged app with `asarUnpack`, Electron keeps the file outside `app.asar`
 * in `app.asar.unpacked`.
 */
export function unpackedDistPath(
  mainDirectory: string,
  relativeFromMain: string,
  packaged: boolean,
  platform: NodeJS.Platform = process.platform,
): string {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const candidate = paths.join(mainDirectory, relativeFromMain)
  if (!packaged) return candidate
  const asarSegment = `${paths.sep}app.asar${paths.sep}`
  if (candidate.includes(asarSegment)) {
    return candidate.replace(asarSegment, `${paths.sep}app.asar.unpacked${paths.sep}`)
  }
  return candidate
}

function fileFingerprint(filePath: string): string {
  try {
    const stat = fs.statSync(filePath)
    return `${stat.size}:${Math.trunc(stat.mtimeMs)}`
  } catch {
    return 'missing'
  }
}

function ptyHostEntryOf(options: DaemonRuntimeOptions, platform: NodeJS.Platform): string {
  return unpackedDistPath(options.mainDirectory, '../pty-host/index.js', options.packaged, platform)
}

/** Whether the daemon runs from a staged copy of Hoot: in packaged Windows builds only. */
function stages(options: DaemonRuntimeOptions, platform: NodeJS.Platform): boolean {
  return platform === 'win32' && options.packaged
}

/**
 * The key of the staged runtime this Hoot uses (see `prepareDaemonRuntime`),
 * which names its folder; `null` where the daemon runs in place. Cheap: it
 * looks only at the sizes and times of two files.
 */
export function daemonRuntimeKey(options: DaemonRuntimeOptions): string | null {
  const platform = options.platform ?? process.platform
  if (!stages(options, platform)) return null
  const safeVersion = options.appVersion.replace(/[^0-9A-Za-z._-]/g, '_') || '0.0.0'
  const hash = createHash('sha256')
    .update(
      `${options.appVersion}\0${fileFingerprint(options.executable)}\0${fileFingerprint(
        ptyHostEntryOf(options, platform),
      )}`,
    )
    .digest('hex')
    .slice(0, 12)
  return `v${safeVersion}-${hash}`
}

/** The daemon running in place, from the install folder or the repository. */
function inPlaceRuntime(options: DaemonRuntimeOptions, platform: NodeJS.Platform): DaemonRuntime {
  return {
    executable: options.executable,
    modulePath: ptyHostEntryOf(options, platform),
    runAsNode: true,
    runtimeKey: null,
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fsp.access(target)
    return true
  } catch {
    return false
  }
}

/** Copies `node-pty` runtime files for the current Windows architecture only. */
async function copyWindowsNodePty(
  sourceDir: string,
  targetDir: string,
  arch: string,
): Promise<void> {
  await fsp.mkdir(targetDir, { recursive: true })
  const pkg = path.join(sourceDir, 'package.json')
  if (await exists(pkg)) await fsp.copyFile(pkg, path.join(targetDir, 'package.json'))
  const libDir = path.join(sourceDir, 'lib')
  if (await exists(libDir)) await fsp.cp(libDir, path.join(targetDir, 'lib'), { recursive: true })
  const prebuild = path.join(sourceDir, 'prebuilds', `win32-${arch}`)
  if (await exists(prebuild)) {
    await fsp.cp(prebuild, path.join(targetDir, 'prebuilds', `win32-${arch}`), { recursive: true })
  }
}

/**
 * Stages the daemon executable, `pty-host`, `node-pty` (including `OpenConsole.exe`
 * and `conpty.dll`), and session CLI/hook resources into `userData/pty-host-runtime/<key>`
 * on packaged Windows builds so NSIS updates can replace `$INSTDIR` cleanly
 * without locking or killing any running sessions. Hoot's executable is
 * about 250 MB, so the copy is made off the main thread, once per version,
 * when a session or the daemon first needs it.
 *
 * On macOS, Linux, and unpackaged development builds, runs directly in place.
 * Falls back to the install folder when staging fails.
 */
export async function prepareDaemonRuntime(options: DaemonRuntimeOptions): Promise<DaemonRuntime> {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const runtimeKey = daemonRuntimeKey(options)
  if (runtimeKey === null) return inPlaceRuntime(options, platform)

  const ptyHostEntry = ptyHostEntryOf(options, platform)
  const runtimeRoot = path.join(options.userData, RUNTIME_DIR_NAME)
  const targetDir = path.join(runtimeRoot, runtimeKey)
  const readyFile = path.join(targetDir, READY_SENTINEL)
  const stagedExe = path.join(targetDir, STAGED_WINDOWS_DAEMON_EXE)
  const stagedPtyHost = path.join(targetDir, 'pty-host', 'index.js')
  const staged: DaemonRuntime = {
    executable: stagedExe,
    modulePath: stagedPtyHost,
    runAsNode: true,
    runtimeKey,
    stagedResources: {
      binDirectory: path.join(targetDir, 'bin'),
      node: stagedExe,
      cliScript: path.join(targetDir, 'cli', 'index.js'),
      openCodePlugin: path.join(targetDir, 'opencode-plugin'),
      piExtension: path.join(targetDir, 'pi-extension', 'hoot.ts'),
      deepSeekPlugin: path.join(targetDir, 'deepseek-plugin'),
      acpProgram: path.join(targetDir, 'acp', 'index.mjs'),
      antigravityHooks: path.join(targetDir, 'antigravity-hooks'),
    },
  }

  if ((await exists(readyFile)) && (await exists(stagedExe)) && (await exists(stagedPtyHost))) {
    return staged
  }

  // Under a name of its own until complete, then renamed into place.
  const stagingDir = path.join(runtimeRoot, `${runtimeKey}${STAGING_SUFFIX}${process.pid}`)
  try {
    await fsp.mkdir(runtimeRoot, { recursive: true })
    await fsp.rm(stagingDir, { recursive: true, force: true })
    await fsp.mkdir(stagingDir, { recursive: true })

    // 1. Copy the minimal Electron-as-Node runtime under a distinct exe name.
    const installDir = path.dirname(options.executable)
    await fsp.copyFile(options.executable, path.join(stagingDir, STAGED_WINDOWS_DAEMON_EXE))
    for (const file of WINDOWS_RUNTIME_FILES) {
      const src = path.join(installDir, file)
      if (await exists(src)) await fsp.copyFile(src, path.join(stagingDir, file))
    }

    // 2. Copy pty-host entry script and node-pty native prebuilds (including OpenConsole.exe).
    await fsp.mkdir(path.join(stagingDir, 'pty-host'), { recursive: true })
    await fsp.copyFile(ptyHostEntry, path.join(stagingDir, 'pty-host', 'index.js'))
    const unpackedRoot = path.join(options.resourcesPath, 'app.asar.unpacked')
    const nodePtySource = path.join(unpackedRoot, 'node_modules', 'node-pty')
    if (await exists(nodePtySource)) {
      await copyWindowsNodePty(
        nodePtySource,
        path.join(stagingDir, 'pty-host', 'node_modules', 'node-pty'),
        arch,
      )
    }

    // 3. Copy hoot CLI, the program for agents without a terminal, launchers, OpenCode
    // plugin, Pi extension, DeepSeek Harness plugin, and Antigravity hooks.
    for (const script of ['../cli/index.js', ACP_PROGRAM]) {
      const source = unpackedDistPath(options.mainDirectory, script, options.packaged, platform)
      if (!(await exists(source))) continue
      const target = path.join(stagingDir, script.replace('../', ''))
      await fsp.mkdir(path.dirname(target), { recursive: true })
      await fsp.copyFile(source, target)
    }
    for (const folder of [
      'bin',
      'opencode-plugin',
      'pi-extension',
      'deepseek-plugin',
      'antigravity-hooks',
    ] as const) {
      const src = path.join(options.resourcesPath, folder)
      if (await exists(src)) {
        await fsp.cp(src, path.join(stagingDir, folder), { recursive: true })
      }
    }

    await fsp.writeFile(path.join(stagingDir, READY_SENTINEL), `${runtimeKey}\n`)
    const complete = async () =>
      (await exists(readyFile)) && (await exists(stagedExe)) && (await exists(stagedPtyHost))
    try {
      // What a removal that stopped half way left of the folder goes first.
      if ((await exists(targetDir)) && !(await complete())) {
        await fsp.rm(targetDir, { recursive: true, force: true })
      }
      await fsp.rename(stagingDir, targetDir)
    } catch {
      // Another startup may have raced and completed staging first.
      await fsp.rm(stagingDir, { recursive: true, force: true })
      if (!(await complete())) throw new Error('Staged daemon runtime is incomplete.')
    }
    return staged
  } catch (error) {
    console.error(
      'Could not stage Windows pty host runtime; falling back to install folder:',
      error,
    )
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => {})
    return inPlaceRuntime(options, platform)
  }
}

/**
 * Removes staged runtime folders other than those of `keepKeys`, which the
 * daemon and the sessions in use refer to. Each folder's executable goes
 * first: Windows refuses to delete it while it runs, as a daemon or `hoot`
 * started from that folder does, and such a folder is then left whole for a
 * later launch rather than half removed. (Windows does let a folder with a
 * running executable be renamed, so renaming it tells nothing.)
 */
export async function pruneStaleDaemonRuntimes(
  userData: string,
  keepKeys: Iterable<string | null | undefined>,
): Promise<void> {
  const runtimeRoot = path.join(userData, RUNTIME_DIR_NAME)
  const kept = new Set<string>()
  for (const key of keepKeys) {
    if (key) kept.add(key)
  }
  let entries: fs.Dirent[]
  try {
    entries = await fsp.readdir(runtimeRoot, { withFileTypes: true })
  } catch {
    return
  }
  const ownStaging = `${STAGING_SUFFIX}${process.pid}`
  for (const entry of entries) {
    if (!entry.isDirectory() || kept.has(entry.name) || entry.name.endsWith(ownStaging)) continue
    const folder = path.join(runtimeRoot, entry.name)
    try {
      await fsp.rm(path.join(folder, STAGED_WINDOWS_DAEMON_EXE), { force: true })
    } catch {
      // Running; retry on a later launch.
      continue
    }
    await fsp.rm(folder, { recursive: true, force: true }).catch(() => {
      // Left for a later launch.
    })
  }
}

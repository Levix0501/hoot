// How the browser extensions that come with Hoot are built, each from its
// folder in src/extensions into one of dist-electron/extensions named by its
// id, where Hoot finds it (see `BrowserExtensions`).
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Plugin } from 'vite'
import type { ElectronOptions } from 'vite-plugin-electron'
import { version as hootVersion } from '../package.json'

const REPOSITORY = path.join(import.meta.dirname, '..')

/** The id Chromium gives an extension with `key` in its manifest. */
export function extensionId(key: string): string {
  const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex')
  return Array.from(hash.slice(0, 32), (digit) =>
    String.fromCharCode(97 + Number.parseInt(digit, 16)),
  ).join('')
}

/**
 * The version of an extension with these files, as Chromium wants it, of
 * numbers alone: Hoot's, and one that tells its files apart, as Chromium goes
 * on with the scripts it has of an extension while its version stays.
 */
export function extensionVersion(hoot: string, files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash('sha256')
  for (const name of [...files.keys()].toSorted()) hash.update(name).update(files.get(name)!)
  return `${/^\d+\.\d+\.\d+/.exec(hoot)?.[0] ?? '0.0.0'}.${hash.digest().readUInt16BE(0)}`
}

/** The files in `folder` and the folders in it, by their paths from it. */
async function filesIn(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
}

/**
 * Puts what an extension has beside its scripts into `target`, after each of
 * them is built: its pages, styles, pictures and texts as they are, and its
 * manifest with its version. Nothing else stays there of an earlier build.
 */
function extensionFiles(source: string, target: string, scripts: readonly string[]): Plugin {
  async function write(): Promise<void> {
    const own = (await filesIn(source)).filter(
      (file) => !file.endsWith('.ts') && file !== 'manifest.json',
    )
    for (const file of own) {
      await fs.mkdir(path.dirname(path.join(target, file)), { recursive: true })
      await fs.copyFile(path.join(source, file), path.join(target, file))
    }
    const manifest = await fs.readFile(path.join(source, 'manifest.json'))
    const files = new Map<string, Uint8Array>([['manifest.json', manifest]])
    for (const file of await filesIn(target)) {
      const built = path.join(target, file)
      if (own.includes(file) || scripts.includes(file)) {
        files.set(file.replaceAll(path.sep, '/'), await fs.readFile(built))
      } else if (file !== 'manifest.json') await fs.rm(built)
    }
    const version = extensionVersion(hootVersion, files)
    await fs.writeFile(
      path.join(target, 'manifest.json'),
      `${JSON.stringify({ version, ...JSON.parse(String(manifest)) }, null, 2)}\n`,
    )
  }

  /** The end of what is written, one after the other: `pnpm dev` builds the scripts at the same time. */
  let writing: Promise<unknown> = Promise.resolve()
  return {
    name: 'hoot:extension-files',
    async buildStart() {
      for (const file of await filesIn(source)) this.addWatchFile(path.join(source, file))
    },
    async writeBundle() {
      const written = writing.then(write)
      writing = written.catch(() => undefined)
      await written
    },
  }
}

/**
 * Builds the extension in `src/extensions/<name>`, whose `scripts` are each a
 * file of its own, as Chromium runs them apart: some in the pages of sites,
 * where there are no modules.
 */
export function extensionBuild(name: string, key: string, scripts: string[]): ElectronOptions[] {
  const source = path.join(REPOSITORY, 'src/extensions', name)
  const outDir = path.join('dist-electron/extensions', extensionId(key))
  const files = extensionFiles(
    source,
    path.join(REPOSITORY, outDir),
    scripts.map((script) => `${script}.js`),
  )
  return scripts.map((script) => ({
    // Hoot copies it anew only as it starts.
    onstart({ startup }) {
      void startup(['.'])
    },
    vite: {
      build: {
        outDir,
        // The other scripts are there too.
        emptyOutDir: false,
        minify: false,
        rolldownOptions: {
          input: path.join(source, `${script}.ts`),
          output: { format: 'iife', entryFileNames: `${script}.js`, codeSplitting: false },
        },
      },
      plugins: [files],
    },
  }))
}

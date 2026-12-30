import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron'
import svgr from 'vite-plugin-svgr'
import { extensionBuild } from './scripts/extension-build.ts'
import translate from './src/extensions/translate/manifest.json' with { type: 'json' }

// Hoot's processes take `fs` to be Electron's `original-fs`, as Visual Studio
// Code does: Electron's own `fs` takes an `.asar` file for a folder, so that,
// say, the `default_app.asar` in an Electron project's dependencies could be
// neither deleted with its worktree nor opened in the file panel. So does
// every package bundled, also one that requires `fs` as it runs; node-pty,
// which is loaded as it is, keeps Electron's. Nothing reads Hoot's own
// app.asar with `fs`: Electron loads Hoot's scripts and page itself, and the
// files Hoot reads as it runs are outside the archive, in its resources.
const originalFs = {
  fs: 'original-fs',
  'node:fs': 'node:original-fs',
  'fs/promises': 'original-fs/promises',
  'node:fs/promises': 'node:original-fs/promises',
}

export default defineConfig({
  resolve: {
    alias: {
      '@': path.join(import.meta.dirname, 'src/renderer'),
    },
  },
  build: { outDir: 'dist', minify: false },
  // The dev server looks for the packages to bundle from Hoot's page alone. By
  // itself Vite starts from every HTML file, and gave up at the phone app's,
  // whose TypeScript configuration needs that app's own install: the window
  // stayed empty.
  optimizeDeps: { entries: ['index.html'] },
  plugins: [
    react(),
    tailwindcss(),
    // `*.svg?react` imports an SVG file as a React component, whose `title`
    // prop replaces the file's own title, or leaves it out when empty.
    svgr({ svgrOptions: { titleProp: true } }),
    electron([
      {
        entry: 'src/main/index.ts',
        onstart({ startup }) {
          void startup(['.'])
        },
        vite: {
          build: {
            outDir: 'dist-electron/main',
            minify: false,
            rolldownOptions: { output: { paths: originalFs } },
          },
        },
      },
      {
        // Sandboxed preload scripts must be CommonJS.
        onstart({ reload }) {
          reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron/preload',
            minify: false,
            rolldownOptions: {
              input: 'src/preload/index.ts',
              output: { format: 'cjs', entryFileNames: 'index.cjs', codeSplitting: false },
            },
          },
        },
      },
      {
        // The preload script of the browser tabs' pages, sandboxed too.
        onstart({ reload }) {
          reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron/browser-preload',
            minify: false,
            rolldownOptions: {
              input: 'src/browser-preload/index.ts',
              output: { format: 'cjs', entryFileNames: 'index.cjs', codeSplitting: false },
            },
          },
        },
      },
      {
        // The preload script of the pages and the service workers of the
        // extensions that browser tabs run, sandboxed too.
        onstart({ reload }) {
          reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron/extension-preload',
            minify: false,
            rolldownOptions: {
              input: 'src/extension-preload/index.ts',
              output: { format: 'cjs', entryFileNames: 'index.cjs', codeSplitting: false },
            },
          },
        },
      },
      {
        entry: 'src/pty-host/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/pty-host',
            minify: false,
            rolldownOptions: {
              external: ['node-pty'],
              output: { codeSplitting: false },
            },
          },
        },
      },
      {
        // The utility process that deletes the files of a worktree.
        entry: 'src/deleter/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/deleter',
            minify: false,
            rolldownOptions: { output: { codeSplitting: false, paths: originalFs } },
          },
        },
      },
      {
        // hoot, the command line program of Hoot's sessions, which Hoot's
        // own executable runs as Node.js.
        entry: 'src/cli/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/cli',
            minify: false,
            rolldownOptions: { output: { codeSplitting: false, paths: originalFs } },
          },
        },
      },
      {
        // The program of the sessions whose agent has no terminal of its own,
        // which the user's Node.js runs: it has no `original-fs`, and takes
        // the file for a module by its name, as no package.json is beside it.
        entry: 'src/acp/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/acp',
            minify: false,
            rolldownOptions: { output: { codeSplitting: false, entryFileNames: 'index.mjs' } },
          },
        },
      },
      {
        // The process that runs the skills program, which Hoot's own
        // executable runs as Node.js too.
        entry: 'src/skills/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/skills',
            minify: false,
            rolldownOptions: { output: { codeSplitting: false, paths: originalFs } },
          },
        },
      },
      // The browser extensions that come with Hoot.
      ...extensionBuild('translate', translate.key, ['worker', 'popup', 'page', 'selection']),
    ]),
  ],
})

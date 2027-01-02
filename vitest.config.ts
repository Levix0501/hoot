import path from 'node:path'
import svgr from 'vite-plugin-svgr'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svgr({ svgrOptions: { titleProp: true } })],
  resolve: {
    alias: {
      '@': path.join(import.meta.dirname, 'src/renderer'),
    },
  },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    // As long for the hooks, which build Git repositories for the worktree tests.
    hookTimeout: 30_000,
    // What a test polls for is often done by Git or another process, which on
    // a busy Windows runner can take longer than the default second.
    expect: { poll: { timeout: 10_000 } },
    projects: [
      {
        extends: true,
        test: {
          name: 'desktop',
          include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: { name: 'relay', include: ['relay/test/**/*.test.ts'] },
      },
      {
        // The editor's tests, as its own configuration has them, with the
        // time that a busy Windows runner may need.
        extends: './packages/notra-editor/vitest.config.ts',
        root: 'packages/notra-editor',
        test: { name: 'notra-editor', testTimeout: 30_000, hookTimeout: 30_000 },
      },
    ],
  },
})

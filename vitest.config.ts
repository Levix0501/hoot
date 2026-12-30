import { defineConfig } from 'vitest/config'

export default defineConfig({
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
        test: { name: 'desktop', include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'] },
      },
      {
        extends: true,
        // The phone app's tests, which run its protocol code against the
        // desktop's own, compiled as the configuration that checks them says:
        // the app's own extends Expo's, which only the app's install has.
        tsconfig: 'tsconfig.node.json',
        test: { name: 'mobile', include: ['mobile/test/**/*.test.ts'] },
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

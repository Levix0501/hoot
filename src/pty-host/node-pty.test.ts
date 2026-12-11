import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type * as NodePty from 'node-pty'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removeTestFolder } from '../main/test-support'

const require = createRequire(import.meta.url)

/** The node-pty Hoot installs, patched as `pnpm-workspace.yaml` says. */
const nodePty = path.dirname(path.dirname(require.resolve('node-pty')))

let tempDir: string

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-node-pty-'))
})

afterEach(async () => {
  await removeTestFolder(tempDir)
})

// A packaged Hoot keeps node-pty in app.asar.unpacked, and its pty host
// daemon runs from there and loads it from there. Only macOS starts
// programs through node-pty's spawn-helper, whose path node-pty works out.
it.runIf(process.platform === 'darwin')(
  'starts a program from a node-pty in app.asar.unpacked, as a packaged Hoot loads it',
  async () => {
    const unpacked = path.join(
      tempDir,
      'Hoot.app/Contents/Resources/app.asar.unpacked/node_modules/node-pty',
    )
    for (const part of ['package.json', 'lib', `prebuilds/darwin-${process.arch}`]) {
      fs.cpSync(path.join(nodePty, part), path.join(unpacked, part), { recursive: true })
    }
    const pty = require(unpacked) as typeof NodePty
    const child = pty.spawn('/bin/echo', ['started'], { cwd: tempDir, env: process.env })
    let output = ''
    child.onData((data) => {
      output += data
    })
    const exit = await new Promise((resolve) => child.onExit(resolve))
    expect(exit).toMatchObject({ exitCode: 0 })
    expect(output).toContain('started')
  },
)

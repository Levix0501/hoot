import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getCodingTool } from '../../shared/tools'
import { removeTestFolder } from '../test-support'
import { uninstallPlanOf } from './install-plans'

let root: string
let home: string

function file(target: string, mode = 0o755): string {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, '#!/bin/sh\n', { mode })
  return target
}

function link(from: string, to: string): string {
  fs.mkdirSync(path.dirname(from), { recursive: true })
  fs.symlinkSync(to, from)
  return from
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-plans-')))
  home = path.join(root, 'home')
  fs.mkdirSync(home)
})

afterAll(() => removeTestFolder(root))

describe('uninstallPlanOf', () => {
  it.skipIf(process.platform === 'win32')(
    'removes Grok Build official launcher symlinks and downloads without touching config or sessions',
    async () => {
      const grokHome = path.join(home, '.grok')
      const binary = file(path.join(grokHome, 'downloads', 'grok-macos-aarch64'))
      const grok = link(path.join(grokHome, 'bin', 'grok'), binary)
      const agent = link(path.join(grokHome, 'bin', 'agent'), binary)
      const gork = link(path.join(grokHome, 'bin', 'gork'), binary)
      file(path.join(grokHome, 'config.toml'), 0o600)
      fs.mkdirSync(path.join(grokHome, 'sessions'), { recursive: true })

      const plan = await uninstallPlanOf(
        getCodingTool('grok'),
        grok,
        { kind: 'official' },
        {
          home,
          env: {},
          platform: process.platform,
          writable: true,
        },
      )
      expect(plan).toEqual({
        kind: 'remove',
        paths: [grok, agent, gork, path.join(grokHome, 'downloads')],
      })
    },
  )

  it.skipIf(process.platform === 'win32')(
    'removes only the Grok Build command when it does not point into downloads, and respects GROK_HOME',
    async () => {
      const customHome = path.join(root, 'custom-grok')
      const binary = file(path.join(customHome, 'downloads', 'grok-linux-x86_64'))
      const grok = link(path.join(customHome, 'bin', 'grok'), binary)
      // Unrelated sibling in bin should not be removed.
      file(path.join(customHome, 'bin', 'agent'))

      const customPlan = await uninstallPlanOf(
        getCodingTool('grok'),
        grok,
        { kind: 'official' },
        {
          home,
          env: { GROK_HOME: customHome },
          platform: process.platform,
          writable: true,
        },
      )
      expect(customPlan).toEqual({
        kind: 'remove',
        paths: [grok, path.join(customHome, 'downloads')],
      })

      const standalone = file(path.join(root, 'standalone', 'bin', 'grok'))
      const standalonePlan = await uninstallPlanOf(
        getCodingTool('grok'),
        standalone,
        { kind: 'official' },
        { home, env: {}, platform: process.platform, writable: true },
      )
      expect(standalonePlan).toEqual({ kind: 'remove', paths: [standalone] })
    },
  )
})

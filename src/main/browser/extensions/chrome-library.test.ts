import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../../test-support'
import {
  chromeFolder,
  copyExtension,
  extensionsOfChrome,
  extensionsOfHoot,
  isNewer,
} from './chrome-library'

const READER = 'abcdefghijklmnopabcdefghijklmnop'
const BLOCKER = 'ponmlkjihgfedcbaponmlkjihgfedcba'
const DOCS_OFFLINE = 'ghbmnnjooekpmoecnnnilnnbdlolhkhi'

let folder: string

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-chrome-')))
})

afterEach(async () => {
  await removeTestFolder(folder)
})

function write(file: string, content = ''): void {
  const target = path.join(folder, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

/** The files in a folder, with those in its folders. */
function filesIn(root: string): string[] {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .toSorted()
}

describe('chromeFolder', () => {
  it('is where Chrome keeps its profiles on each system', () => {
    expect(chromeFolder('darwin', '/home', undefined)).toBe(
      path.join('/home', 'Library', 'Application Support', 'Google', 'Chrome'),
    )
    expect(chromeFolder('win32', '/home', '/local')).toBe(
      path.join('/local', 'Google', 'Chrome', 'User Data'),
    )
    expect(chromeFolder('win32', '/home', undefined)).toBe(
      path.join('/home', 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),
    )
    expect(chromeFolder('linux', '/home', undefined)).toBe(
      path.join('/home', '.config', 'google-chrome'),
    )
  })
})

describe('isNewer', () => {
  it('compares versions by their numbers', () => {
    expect(isNewer('1.10.0_0', '1.9.9_0')).toBe(true)
    expect(isNewer('1.9.9_0', '1.10.0_0')).toBe(false)
    expect(isNewer('2.0_0', '1.9.9.9_0')).toBe(true)
    expect(isNewer('1.0_1', '1.0_0')).toBe(true)
    expect(isNewer('1.0_0', '1.0_0')).toBe(false)
  })
})

describe('extensionsOfChrome', () => {
  it('finds those of every profile, each in its newest version', async () => {
    write(`Default/Extensions/${READER}/1.9_0/manifest.json`)
    write(`Default/Extensions/${READER}/1.10_0/manifest.json`)
    write(`Profile 1/Extensions/${READER}/1.2_0/manifest.json`)
    write(`Profile 1/Extensions/${BLOCKER}/3.0_0/manifest.json`)
    expect(await extensionsOfChrome(folder)).toEqual(
      new Map([
        [READER, path.join(folder, 'Default', 'Extensions', READER, '1.10_0')],
        [BLOCKER, path.join(folder, 'Profile 1', 'Extensions', BLOCKER, '3.0_0')],
      ]),
    )
  })

  it("leaves out what is no extension, and Chrome's own", async () => {
    write('Default/Extensions/Temp/1.0_0/manifest.json')
    write(`Default/Extensions/${DOCS_OFFLINE}/1.0_0/manifest.json`)
    write('Local State')
    expect(await extensionsOfChrome(folder)).toEqual(new Map())
  })

  it('finds none without Chrome', async () => {
    expect(await extensionsOfChrome(path.join(folder, 'none'))).toEqual(new Map())
  })
})

describe('extensionsOfHoot', () => {
  it('finds those in folders named by their ids', async () => {
    write(`${READER}/manifest.json`)
    write('.DS_Store')
    expect(await extensionsOfHoot(folder)).toEqual(new Map([[READER, path.join(folder, READER)]]))
    expect(await extensionsOfHoot(path.join(folder, 'none'))).toEqual(new Map())
  })
})

describe('copyExtension', () => {
  it("copies its files, without what Chrome checks them against, over an older copy's", async () => {
    write('source/manifest.json', '{}')
    write('source/_metadata/verified_contents.json')
    write('source/scripts/a.js', 'a')
    write('source/scripts/_metadata/b.js', 'b')
    write('copy/old.js')
    await copyExtension(path.join(folder, 'source'), path.join(folder, 'copy'))
    expect(filesIn(path.join(folder, 'copy'))).toEqual([
      'manifest.json',
      'scripts/_metadata/b.js',
      'scripts/a.js',
    ])
    expect(fs.readFileSync(path.join(folder, 'copy', 'scripts', 'a.js'), 'utf8')).toBe('a')
    expect(filesIn(path.join(folder, 'source'))).toContain('_metadata/verified_contents.json')
  })

  it.skipIf(process.platform === 'win32')('leaves out links', async () => {
    write('outside.txt', 'mine')
    write('source/manifest.json', '{}')
    fs.symlinkSync(path.join(folder, 'outside.txt'), path.join(folder, 'source', 'link.txt'))
    await copyExtension(path.join(folder, 'source'), path.join(folder, 'copy'))
    expect(filesIn(path.join(folder, 'copy'))).toEqual(['manifest.json'])
  })

  it('leaves a copy without a manifest when the extension has none', async () => {
    write('source/a.js')
    await expect(
      copyExtension(path.join(folder, 'source'), path.join(folder, 'copy')),
    ).rejects.toThrow(/manifest\.json/)
  })
})

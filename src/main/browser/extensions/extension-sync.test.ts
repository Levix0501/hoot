import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeTestFolder } from '../../test-support'
import type { TellEvent } from './extension-api'
import { ExtensionData } from './extension-data'
import { ExtensionSync } from './extension-sync'
import { BLOCKER, callMethod, runningExtension } from './test-support'

let folder: string
const tell = vi.fn<TellEvent>()
const extension = runningExtension()

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-sync-')))
  tell.mockReset()
})

afterEach(async () => {
  await removeTestFolder(folder)
})

/** Calls `chrome.storage.sync` as it is after Hoot started anew. */
function call(name: string, ...args: unknown[]): Promise<unknown> {
  const { methods } = new ExtensionSync(new ExtensionData(folder), tell)
  return callMethod(methods, extension, `storage.sync.${name}`, ...args)
}

/** What the extension was told, but for the events' names. */
function told(event: string): unknown[] {
  return tell.mock.calls.filter(([name]) => name === event).map(([, args]) => args(extension))
}

describe('storage.sync', () => {
  it('keeps what an extension sets, each with its own', async () => {
    await call('set', { theme: 'dark', sites: ['a.com', null] })
    expect(await call('get', null)).toEqual({ theme: 'dark', sites: ['a.com', null] })
    expect(await call('get', 'theme')).toEqual({ theme: 'dark' })
    expect(await call('get', ['sites', 'none'])).toEqual({ sites: ['a.com', null] })
    expect(await call('get', { theme: 'light', size: 12 })).toEqual({ theme: 'dark', size: 12 })
    expect(await call('getKeys')).toEqual(['theme', 'sites'])
    const { methods } = new ExtensionSync(new ExtensionData(folder), tell)
    const other = runningExtension({}, BLOCKER)
    expect(await callMethod(methods, other, 'storage.sync.get')).toEqual({})
  })

  it('removes the items named, or all', async () => {
    await call('set', { a: 1, b: 2, c: 3 })
    await call('remove', 'a')
    await call('remove', ['b', 'none'])
    expect(await call('get')).toEqual({ c: 3 })
    await call('clear')
    expect(await call('get')).toEqual({})
  })

  it('tells of what changed, once', async () => {
    await call('set', { a: 1, b: 2 })
    await call('set', { a: 1, b: 3 })
    await call('set', { a: 1 })
    await call('remove', 'a')
    const changes = [
      { a: { newValue: 1 }, b: { newValue: 2 } },
      { b: { oldValue: 2, newValue: 3 } },
      { a: { oldValue: 1 } },
    ]
    expect(told('storage.sync.onChanged')).toEqual(changes.map((change) => [change]))
    expect(told('storage.onChanged')).toEqual(changes.map((change) => [change, 'sync']))
    expect(tell.mock.calls.every(([, , only]) => only === extension.id)).toBe(true)
  })

  it('counts the bytes of the names and the values as JSON', async () => {
    await call('set', { a: 'é', long: [1, 2] })
    expect(await call('getBytesInUse', 'a')).toBe(1 + 4)
    expect(await call('getBytesInUse', null)).toBe(1 + 4 + 4 + 5)
  })

  it("has Chrome's limits, and leaves what was there beyond them", async () => {
    await call('set', { small: 1 })
    await expect(call('set', { large: 'x'.repeat(8_192) })).rejects.toThrow('QUOTA_BYTES_PER_ITEM')
    const many = Object.fromEntries(Array.from({ length: 512 }, (_, index) => [`k${index}`, 1]))
    await expect(call('set', many)).rejects.toThrow('MAX_ITEMS')
    const large = Object.fromEntries(
      Array.from({ length: 13 }, (_, index) => [`k${index}`, 'x'.repeat(8_000)]),
    )
    await expect(call('set', large)).rejects.toThrow('QUOTA_BYTES quota')
    expect(await call('get')).toEqual({ small: 1 })
  })
})

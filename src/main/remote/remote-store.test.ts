import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { RemoteStore, type StoredComputer } from './remote-store'

let directory: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-remote-store-')), 'nested')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

const settings = () =>
  JSON.parse(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8')) as Record<
    string,
    unknown
  >

function computer(id: string, name: string, slot: number): StoredComputer {
  return { id, slot, name, host: '192.168.1.20', port: 4668, addedAt: 1, projects: [] }
}

const macMini = computer('ab'.repeat(32), 'Mac mini', 1)
const studioPc = computer('cd'.repeat(32), 'Studio PC', 2)
const imac = computer('ef'.repeat(32), 'iMac', 3)

describe('RemoteStore', () => {
  it('keeps nothing until something changes, sharing off', () => {
    const store = new RemoteStore(directory)
    expect(store.sharing).toBe(false)
    expect(store.port).toBeNull()
    expect(store.paired()).toEqual([])
    expect(store.computers()).toEqual([])
    expect(fs.existsSync(path.join(directory, 'settings.json'))).toBe(false)
  })

  it('keeps the relay until it is taken away, and none that is no address', () => {
    const store = new RemoteStore(directory)
    expect(store.relay).toBeNull()
    store.setRelay({ host: 'relay.example.com', port: 443 })
    expect(new RemoteStore(directory).relay).toEqual({ host: 'relay.example.com', port: 443 })
    store.setRelay(null)
    expect(settings()).toEqual({})
    for (const remoteRelay of ['https://relay.example.com', 443]) {
      fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ remoteRelay }))
      expect(new RemoteStore(directory).relay).toBeNull()
    }
  })

  it('keeps the computers in their order, one in the place of another it replaces', () => {
    const store = new RemoteStore(directory)
    store.saveComputer(macMini)
    store.saveComputer(studioPc)
    store.saveComputer({ ...macMini, name: 'Mac mini (Office)' })
    expect(store.computers().map((known) => known.name)).toEqual(['Mac mini (Office)', 'Studio PC'])

    // Paired again with a new certificate: in the old one's place.
    store.saveComputer(imac, macMini.id)
    expect(new RemoteStore(directory).computers().map((known) => known.name)).toEqual([
      'iMac',
      'Studio PC',
    ])
    store.removeComputer(studioPc.id)
    expect(store.computers().map((known) => known.name)).toEqual(['iMac'])
  })

  it('never gives a slot twice, not even one of a computer removed', () => {
    const store = new RemoteStore(directory)
    expect(store.newSlot()).toBe(1)
    store.saveComputer(macMini)
    store.saveComputer(studioPc)
    expect(store.newSlot()).toBe(3)
    store.removeComputer(studioPc.id)
    expect(new RemoteStore(directory).newSlot()).toBe(4)
  })

  it('gives the computers kept without a slot theirs, after the slots given', () => {
    fs.mkdirSync(directory, { recursive: true })
    const { slot: _, ...withoutSlot } = macMini
    fs.writeFileSync(
      path.join(directory, 'settings.json'),
      JSON.stringify({
        remoteComputers: [withoutSlot, studioPc, { ...imac, slot: undefined }],
        remoteNextSlot: 5,
      }),
    )
    const store = new RemoteStore(directory)
    expect(store.computers()).toEqual([{ ...macMini, slot: 5 }, studioPc, { ...imac, slot: 6 }])
    expect(store.newSlot()).toBe(7)
  })

  it('keeps one entry for a computer that paired again', () => {
    const store = new RemoteStore(directory)
    store.addPaired({ id: macMini.id, name: 'MacBook', pairedAt: 1 })
    store.addPaired({ id: macMini.id, name: 'MacBook Pro', pairedAt: 2 })
    expect(store.paired()).toEqual([{ id: macMini.id, name: 'MacBook Pro', pairedAt: 2 }])
    store.removePaired(macMini.id)
    expect(store.paired()).toEqual([])
  })

  it('takes a project without an icon, as an older Hoot lists it, or with one it does not have', () => {
    fs.mkdirSync(directory, { recursive: true })
    const project = { id: 1, root: '/work/alpha', name: 'alpha' }
    const icons = [undefined, { kind: 'icon', name: 'later', color: 'red' }, { kind: 'photo' }]
    const projects = icons.map((icon) => ({ ...project, icon }))
    fs.writeFileSync(
      path.join(directory, 'settings.json'),
      JSON.stringify({ remoteComputers: [{ ...macMini, projects }] }),
    )
    expect(new RemoteStore(directory).computers()[0]?.projects).toEqual(
      icons.map(() => ({ ...project, icon: null })),
    )
  })

  it('leaves out what it cannot read, and keeps the other settings', () => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(
      path.join(directory, 'settings.json'),
      JSON.stringify({
        sidebarWidth: 300,
        remotePort: 70_000,
        remoteComputers: [macMini, { ...studioPc, id: 'Studio PC' }, { ...imac, projects: 'x' }],
        remotePaired: [{ id: 'nope', name: 'x', pairedAt: 1 }],
      }),
    )
    const store = new RemoteStore(directory)
    expect(store.port).toBeNull()
    expect(store.paired()).toEqual([])
    expect(store.computers()).toEqual([macMini, { ...imac, projects: [] }])
    store.setSharing(true)
    store.setPort(4669)
    expect(settings()).toMatchObject({ sidebarWidth: 300, remoteSharing: true, remotePort: 4669 })
  })

  it('makes its certificate once, and keeps it', () => {
    const identity = new RemoteStore(directory).identity()
    expect(identity.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(new RemoteStore(directory).identity()).toEqual(identity)
  })

  it('makes its certificate again when the file holds none, keeping the file aside', () => {
    const file = path.join(directory, 'remote-identity.json')
    const { cert, fingerprint } = new RemoteStore(directory).identity()
    for (const text of ['{"key":"x","cert":"y"}', JSON.stringify({ key: 'x', cert }), '{']) {
      fs.writeFileSync(file, text)
      expect(new RemoteStore(directory).identity().fingerprint).not.toBe(fingerprint)
      expect(fs.readFileSync(`${file}.unreadable`, 'utf8')).toBe(text)
    }
  })

  // Windows reads a file whatever its mode.
  it.skipIf(process.platform === 'win32')(
    'keeps a certificate it cannot read for now, and says so',
    () => {
      const file = path.join(directory, 'remote-identity.json')
      const { fingerprint } = new RemoteStore(directory).identity()
      fs.chmodSync(file, 0o000)
      try {
        expect(() => new RemoteStore(directory).identity()).toThrow(/EACCES/)
      } finally {
        fs.chmodSync(file, 0o600)
      }
      expect(new RemoteStore(directory).identity().fingerprint).toBe(fingerprint)
    },
  )
})

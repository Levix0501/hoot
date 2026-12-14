// electron-builder's afterPack hook: it runs once the app is put together and
// before it is signed.
//
// On macOS it gives Hoot's executable a UUID of its own. Every Electron app
// of one Electron version ships the same executable, and with it the same
// LC_UUID, and macOS keeps the Local Network permission by that UUID
// (electron/electron#55101). Hoot would then share the permission with every
// such app: the system does not ask, and connections to the other computers
// on the network fail. The UUID depends only on the app and the processor,
// so an update keeps the permission the user gave.
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** The load command that holds a Mach-O file's UUID. */
const LC_UUID = 0x1b
const MH_MAGIC = 0xfeedface
const MH_MAGIC_64 = 0xfeedfacf
const MH_CIGAM = 0xcefaedfe
const MH_CIGAM_64 = 0xcffaedfe
const FAT_MAGIC = 0xcafebabe
const FAT_MAGIC_64 = 0xcafebabf

/** A UUID that depends only on the app and the processor type, version 8 as RFC 9562 has it. */
export function fixedUuid(appId: string, cpuType: number): Buffer {
  const uuid = crypto.createHash('sha256').update(`${appId}:${cpuType}`).digest().subarray(0, 16)
  uuid[6] = (uuid[6]! & 0x0f) | 0x80
  uuid[8] = (uuid[8]! & 0x3f) | 0x80
  return Buffer.from(uuid)
}

/** Writes the UUID `uuidOf` gives for its processor type into the Mach-O image at `offset`. */
function setImageUuid(binary: Buffer, offset: number, uuidOf: (cpuType: number) => Buffer): void {
  const magic = binary.readUInt32LE(offset)
  const littleEndian = magic === MH_MAGIC || magic === MH_MAGIC_64
  if (!littleEndian && magic !== MH_CIGAM && magic !== MH_CIGAM_64) {
    throw new Error(`No Mach-O image at offset ${offset}.`)
  }
  const is64 = magic === MH_MAGIC_64 || magic === MH_CIGAM_64
  const read = (at: number) =>
    littleEndian ? binary.readUInt32LE(offset + at) : binary.readUInt32BE(offset + at)
  const cpuType = read(4)
  const commands = read(16)
  let at = is64 ? 32 : 28
  for (let index = 0; index < commands; index++) {
    const command = read(at)
    const size = read(at + 4)
    if (command === LC_UUID) {
      if (size < 24) throw new Error('The LC_UUID load command is too short.')
      const uuid = uuidOf(cpuType)
      if (uuid.length !== 16) throw new Error('A UUID has 16 bytes.')
      uuid.copy(binary, offset + at + 8)
      return
    }
    if (size < 8) throw new Error('A load command is too short.')
    at += size
  }
  throw new Error(`The Mach-O image at offset ${offset} has no LC_UUID.`)
}

/**
 * Writes a UUID into each image of a Mach-O executable, one built for a
 * single processor or a universal one, and gives how many images it changed.
 */
export function setExecutableUuids(binary: Buffer, uuidOf: (cpuType: number) => Buffer): number {
  const magic = binary.readUInt32BE(0)
  if (magic !== FAT_MAGIC && magic !== FAT_MAGIC_64) {
    setImageUuid(binary, 0, uuidOf)
    return 1
  }
  const count = binary.readUInt32BE(4)
  const entrySize = magic === FAT_MAGIC ? 20 : 32
  for (let index = 0; index < count; index++) {
    const entry = 8 + index * entrySize
    const offset =
      magic === FAT_MAGIC
        ? binary.readUInt32BE(entry + 8)
        : Number(binary.readBigUInt64BE(entry + 8))
    setImageUuid(binary, offset, uuidOf)
  }
  return count
}

/**
 * Signs a Mach-O file ad hoc as a file of its own, under `identifier`.
 * codesign takes a bundle's main executable for the whole bundle, which it
 * refuses to sign while code inside has no signature, as Electron's helper
 * apps for Intel Macs have none; a copy outside the bundle is signed alone.
 */
export async function signAdHoc(file: string, identifier: string): Promise<void> {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'hoot-sign-'))
  try {
    const copy = path.join(folder, path.basename(file))
    await fs.promises.copyFile(file, copy)
    await execFileAsync('/usr/bin/codesign', [
      '--force',
      '--sign',
      '-',
      '--identifier',
      identifier,
      copy,
    ])
    await fs.promises.copyFile(copy, file)
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true })
  }
}

/** What electron-builder passes the hook, as far as it is used here. */
interface AfterPackContext {
  appOutDir: string
  electronPlatformName: string
  packager: { appInfo: { productFilename: string; id: string } }
}

export default async function afterPack(context: AfterPackContext): Promise<void> {
  if (context.electronPlatformName !== 'darwin') return
  const { productFilename, id } = context.packager.appInfo
  const executable = path.join(
    context.appOutDir,
    `${productFilename}.app`,
    'Contents',
    'MacOS',
    productFilename,
  )
  const binary = await fs.promises.readFile(executable)
  setExecutableUuids(binary, (cpuType) => fixedUuid(id, cpuType))
  await fs.promises.writeFile(executable, binary)
  // That breaks the signature the executable came with, and Apple silicon
  // does not run an executable whose signature is broken: it is signed ad
  // hoc, for a build that is not signed. Signing the app signs it again.
  if (process.platform === 'darwin') await signAdHoc(executable, id)
}

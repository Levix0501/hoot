import { describe, expect, it } from 'vitest'
import { fixedUuid, setExecutableUuids } from './after-pack'

const CPU_ARM64 = 0x0100000c
const CPU_X86_64 = 0x01000007

/** A 64-bit little-endian Mach-O image: a segment command, then an LC_UUID filled with `fill`. */
function image(cpuType: number, fill: number): Buffer {
  const header = Buffer.alloc(32)
  header.writeUInt32LE(0xfeedfacf, 0)
  header.writeUInt32LE(cpuType, 4)
  header.writeUInt32LE(2, 16) // two load commands
  const segment = Buffer.alloc(72)
  segment.writeUInt32LE(0x19, 0) // LC_SEGMENT_64
  segment.writeUInt32LE(72, 4)
  const uuid = Buffer.alloc(24, fill)
  uuid.writeUInt32LE(0x1b, 0)
  uuid.writeUInt32LE(24, 4)
  header.writeUInt32LE(segment.length + uuid.length, 20)
  return Buffer.concat([header, segment, uuid, Buffer.alloc(16, 0xee)])
}

/** A universal executable holding the images, each 4 KiB aligned. */
function universal(images: Array<{ cpuType: number; image: Buffer }>): Buffer {
  const header = Buffer.alloc(4096)
  header.writeUInt32BE(0xcafebabe, 0)
  header.writeUInt32BE(images.length, 4)
  const parts: Buffer[] = [header]
  let offset = 4096
  images.forEach((entry, index) => {
    const at = 8 + index * 20
    header.writeUInt32BE(entry.cpuType, at)
    header.writeUInt32BE(offset, at + 8)
    header.writeUInt32BE(entry.image.length, at + 12)
    header.writeUInt32BE(12, at + 16)
    const padded = Buffer.alloc(Math.ceil(entry.image.length / 4096) * 4096)
    entry.image.copy(padded)
    parts.push(padded)
    offset += padded.length
  })
  return Buffer.concat(parts)
}

describe('fixedUuid', () => {
  it('is the same for the same app and processor, and different otherwise', () => {
    expect(fixedUuid('dev.hootcode.app', CPU_ARM64)).toEqual(
      fixedUuid('dev.hootcode.app', CPU_ARM64),
    )
    expect(fixedUuid('dev.hootcode.app', CPU_ARM64)).not.toEqual(
      fixedUuid('dev.hootcode.app', CPU_X86_64),
    )
    expect(fixedUuid('dev.hootcode.app', CPU_ARM64)).not.toEqual(
      fixedUuid('com.example.other', CPU_ARM64),
    )
  })

  it('is a version 8 UUID of the RFC 9562 variant', () => {
    const uuid = fixedUuid('dev.hootcode.app', CPU_ARM64)
    expect(uuid).toHaveLength(16)
    expect(uuid[6]! >> 4).toBe(8)
    expect(uuid[8]! >> 6).toBe(0b10)
  })
})

describe('setExecutableUuids', () => {
  it('replaces the UUID of an executable for one processor and nothing else', () => {
    const original = image(CPU_ARM64, 0xaa)
    const binary = Buffer.from(original)
    const uuid = Buffer.alloc(16, 0x42)
    expect(setExecutableUuids(binary, () => uuid)).toBe(1)
    const at = 32 + 72 + 8
    expect(binary.subarray(at, at + 16)).toEqual(uuid)
    expect(binary.subarray(0, at)).toEqual(original.subarray(0, at))
    expect(binary.subarray(at + 16)).toEqual(original.subarray(at + 16))
  })

  it('gives each image of a universal executable the UUID of its processor', () => {
    const binary = universal([
      { cpuType: CPU_X86_64, image: image(CPU_X86_64, 0xaa) },
      { cpuType: CPU_ARM64, image: image(CPU_ARM64, 0xbb) },
    ])
    const seen: number[] = []
    const count = setExecutableUuids(binary, (cpuType) => {
      seen.push(cpuType)
      return Buffer.alloc(16, cpuType === CPU_ARM64 ? 0x01 : 0x02)
    })
    expect(count).toBe(2)
    expect(seen).toEqual([CPU_X86_64, CPU_ARM64])
    const uuidAt = (offset: number) => binary.subarray(offset + 112, offset + 128)
    expect(uuidAt(4096)).toEqual(Buffer.alloc(16, 0x02))
    expect(uuidAt(8192)).toEqual(Buffer.alloc(16, 0x01))
  })

  it('refuses a file that is not a Mach-O executable', () => {
    expect(() => setExecutableUuids(Buffer.alloc(64), () => Buffer.alloc(16))).toThrow(
      'No Mach-O image',
    )
  })

  it('refuses an image without a UUID', () => {
    const binary = image(CPU_ARM64, 0xaa)
    // Turn the LC_UUID into another command.
    binary.writeUInt32LE(0x26, 32 + 72)
    expect(() => setExecutableUuids(binary, () => Buffer.alloc(16))).toThrow('has no LC_UUID')
  })
})

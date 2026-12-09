import type { SystemMemory } from '../../shared/usage'

/**
 * The computer's memory, in bytes, from what Electron's
 * `process.getSystemMemoryInfo()` reports, in KiB: all of it, and how much
 * is in use. On macOS, the files the system keeps in RAM and the memory
 * apps marked as purgeable count as free, as Activity Monitor counts them:
 * the system gives them up as soon as anything needs the room.
 */
export function systemMemory(
  info: { total: number; free: number; fileBacked?: number; purgeable?: number },
  platform: NodeJS.Platform,
): SystemMemory {
  const reclaimable = platform === 'darwin' ? (info.fileBacked ?? 0) + (info.purgeable ?? 0) : 0
  const used = Math.min(info.total, Math.max(0, info.total - info.free - reclaimable))
  return { total: info.total * 1_024, used: used * 1_024 }
}

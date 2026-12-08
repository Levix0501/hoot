const MIB = 1_024 ** 2
const GIB = 1_024 ** 3

/**
 * Memory in bytes, in MB below 1000 MB and in GB from there, so that it
 * never takes four digits: `345 MB`, `1.2 GB`.
 */
export function formatMemory(bytes: number): string {
  const megabytes = Math.round(bytes / MIB)
  return megabytes < 1_000 ? `${megabytes} MB` : `${(bytes / GIB).toFixed(1)} GB`
}

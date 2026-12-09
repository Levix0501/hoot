const GIB = 1_024 ** 3

/** Memory in bytes, in GB with a decimal, as Activity Monitor and Task Manager count GB: `12.3GB`. */
export function formatGigabytes(bytes: number): string {
  return `${(bytes / GIB).toFixed(1)}GB`
}

/**
 * How long ago `at` was at `now`, both in milliseconds since the Unix epoch,
 * as short as the end of a row has room for: `now` under a minute, then in
 * whole minutes (`4m`), hours (`2h`) or days (`3d`). A time to come, as from
 * a computer whose clock is ahead, is now.
 */
export function timeAgo(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

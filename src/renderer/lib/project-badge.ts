/**
 * What a project's badge in the sidebar's column of projects shows: one or
 * two characters of its name. Whatever is neither a letter nor a digit only
 * parts the name, and the parts that start with a letter count before the
 * others, which are mostly numbers, as a version's. Of two or more of them,
 * as in `payments-api` or `hoot-0.1.0-alpha.0`, the first character of each
 * of the first two, in upper case (`PA`, `HA`); of one, its first two
 * characters, the first in upper case (`St` for `storefront`, `Ho` for
 * `hoot-0.1.0`, `海图` for `海图`).
 */
export function projectInitials(name: string): string {
  const parts = name.split(/[^\p{L}\p{N}]+/u).filter((part) => part !== '')
  if (parts.length === 0) return Array.from(name)[0] ?? ''
  const words = parts.filter((part) => /^\p{L}/u.test(part))
  const counted = words.length > 0 ? words : parts
  if (counted.length > 1) {
    return counted
      .slice(0, 2)
      .map((part) => Array.from(part)[0]!)
      .join('')
      .toUpperCase()
  }
  const [first = '', second = ''] = Array.from(counted[0]!)
  return first.toUpperCase() + second
}

/** The angle between the hues of projects added one after another, the golden angle. */
const GOLDEN_ANGLE = 137.508

/**
 * The hue of a project's badge, in degrees, which stays the same as long as
 * the project is listed: from the id of a project of this computer, whose
 * hues then stand far apart in the order the projects were added, or from the
 * root of another computer's, as `remotePath` makes it.
 */
export function projectHue(key: number | string): number {
  if (typeof key === 'number') return Math.round((key * GOLDEN_ANGLE) % 360)
  // FNV-1a, which spreads close roots apart.
  let hash = 0x811c9dc5
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) % 360
}

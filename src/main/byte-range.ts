/** The byte range a request asks for, of a file of `size` bytes; `null` for none; `'unsatisfiable'` for none in the file. */
export function requestedRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null | 'unsatisfiable' {
  if (header === null) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  // Several ranges, or another unit: the whole file answers it.
  if (match === null) return null
  const [, first, last] = match
  if (first === '' && last === '') return null
  let start: number
  let end: number
  if (first === '') {
    // The last `last` bytes.
    start = Math.max(0, size - Number(last))
    end = size - 1
  } else {
    start = Number(first)
    end = last === '' ? size - 1 : Math.min(Number(last), size - 1)
  }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

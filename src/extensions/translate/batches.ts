/**
 * How long the texts of a question are together, in characters: at least, as long as there are
 * more, and at most, unless a single one is longer.
 */
const MIN_LENGTH = 200
const MAX_LENGTH = 2_000

const MAX_TEXTS = 20

/**
 * The texts to be asked for now, in `questions` questions at most, each about
 * as long as the others, as they are answered at the same time. The rest waits
 * until one of them is.
 */
export function batches(texts: readonly string[], questions: number): string[][] {
  const all = texts.reduce((sum, { length }) => sum + length, 0)
  const each = Math.min(Math.max(all / questions, MIN_LENGTH), MAX_LENGTH)
  const batched: string[][] = []
  let length = 0
  for (const text of texts) {
    const batch = batched.at(-1)
    // One goes where more of it has room.
    if (batch !== undefined && batch.length < MAX_TEXTS && length + text.length / 2 <= each) {
      batch.push(text)
      length += text.length
    } else {
      if (batched.length === questions) break
      batched.push([text])
      length = text.length
    }
  }
  return batched
}

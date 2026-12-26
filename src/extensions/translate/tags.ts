/**
 * What stays as it is in a paragraph, such as code, as a model is given it: a
 * tag of its number, from 1, around what tells what it is, `<1>npm run</1>`,
 * or `<2/>` where nothing does.
 */
export function tagOf(number: number, telling: string | null): string {
  return telling === null ? `<${number}/>` : `<${number}>${telling}</${number}>`
}

/** A tag with what is in it, and what is left of one. */
const TAG = /<(\d+)\s*(?:\/>|>[\s\S]*?<\/\1\s*>)/g
const TAG_END = /<\/?\d+\s*\/?>/g

/** A text without its tags, though with what is in them. */
export function withoutTags(text: string): string {
  return text.replace(TAG_END, '')
}

/** A part of a paragraph: words, or the number of what stays as it is. */
export type Part = string | number

/** A paragraph as a model gives it back, in its parts, where `count` of what is in there stays as it is. */
export function partsFrom(text: string, count: number): Part[] {
  const parts: Part[] = []
  let at = 0
  const addWords = (until: number) => {
    const words = withoutTags(text.slice(at, until))
    if (words !== '') parts.push(words)
  }
  for (const match of text.matchAll(TAG)) {
    const number = Number(match[1])
    if (number < 1 || number > count) continue
    addWords(match.index)
    parts.push(number)
    at = match.index + match[0].length
  }
  addWords(text.length)
  return parts
}

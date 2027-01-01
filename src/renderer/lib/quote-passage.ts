import { passageIn } from './chat-quotes'

/** Where a character of a text is, in the text node that holds it. */
interface Place {
  node: Text
  offset: number
}

/** The text under `root`, and where each of its characters is. */
function textPlaces(root: Node): { text: string; places: Place[] } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let text = ''
  const places: Place[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const value = node.textContent ?? ''
    for (let offset = 0; offset < value.length; offset += 1) {
      places.push({ node: node as Text, offset })
    }
    text += value
  }
  return { text, places }
}

/**
 * The range in `root` whose text is `passage`, the last such, ignoring how
 * white space runs. `null` where the passage is not there.
 */
export function passageRange(root: Node, passage: string): Range | null {
  const { text, places } = textPlaces(root)
  const found = passageIn(text, passage)
  if (found === null || found.end > places.length) return null
  const start = places[found.start]
  const end = places[found.end - 1]
  if (start === undefined || end === undefined) return null
  const range = document.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset + 1)
  return range
}

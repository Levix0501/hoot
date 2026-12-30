/** The text of each cell of a table, row by row. */
export function cellsOf(table: Element): string[][] {
  return [...table.querySelectorAll('tr')].map((row) =>
    [...row.children].map((cell) => cell.textContent),
  )
}

/** A cell of a CSV file, in quotes where it needs them. */
function csvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Rows of cells as a CSV file, in UTF-8, which spreadsheets know by the mark it starts with. */
export function csvOf(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => `${row.map(csvCell).join(',')}\r\n`).join('')}`
}

/** What is about as wide as it is high: the characters of Chinese, Japanese and Korean, and emoji. */
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}\u3000-\u303F\uFF01-\uFF60]/u

/** How wide each other character is, on average, as a part of its size. */
const NARROW = 0.55

/** How wide a column with much to say is at least, in the size of its characters. */
const ENOUGH = 7

/** How wide the columns of a table have to be, in the size of their characters, for none to be broken after every few of them. */
export function columnWidths(rows: readonly (readonly string[])[]): number[] {
  const [first = []] = rows
  return first.map((_, column) =>
    Math.max(
      ...rows.map((row) => {
        let width = 0
        for (const character of row[column] ?? '') {
          width += WIDE.test(character) ? 1 : NARROW
          if (width >= ENOUGH) return ENOUGH
        }
        return width
      }),
    ),
  )
}

import { describe, expect, it } from 'vitest'
import { markdownPathsIn } from './markdown-paths'

/** The paths found, and the text each link covers. */
function found(line: string): { path: string; text: string }[] {
  return markdownPathsIn(line).map((match) => ({
    path: match.path,
    text: line.slice(match.start, match.end),
  }))
}

describe('markdownPathsIn', () => {
  it('finds relative, absolute and home paths', () => {
    expect(found('docs/plan.md ./notes.md ~/todo.markdown /Users/me/README.md')).toEqual([
      { path: 'docs/plan.md', text: 'docs/plan.md' },
      { path: './notes.md', text: './notes.md' },
      { path: '~/todo.markdown', text: '~/todo.markdown' },
      { path: '/Users/me/README.md', text: '/Users/me/README.md' },
    ])
  })

  it('takes the extension in any case', () => {
    expect(found('NOTES.MD')).toEqual([{ path: 'NOTES.MD', text: 'NOTES.MD' }])
  })

  it('finds Windows paths', () => {
    expect(found(String.raw`Wrote C:\notes\todo.md`)).toEqual([
      { path: String.raw`C:\notes\todo.md`, text: String.raw`C:\notes\todo.md` },
    ])
  })

  it('leaves a line and a column out of the path, and in the link', () => {
    expect(found('see docs/plan.md:12:3 and a.md:7')).toEqual([
      { path: 'docs/plan.md', text: 'docs/plan.md:12:3' },
      { path: 'a.md', text: 'a.md:7' },
    ])
  })

  it('finds paths in brackets, quotes and backticks', () => {
    expect(found('⏺ Write(docs/plan.md)')).toEqual([{ path: 'docs/plan.md', text: 'docs/plan.md' }])
    expect(found('[plan](docs/plan.md) `README.md` "a.md" <b.md>')).toEqual([
      { path: 'docs/plan.md', text: 'docs/plan.md' },
      { path: 'README.md', text: 'README.md' },
      { path: 'a.md', text: 'a.md' },
      { path: 'b.md', text: 'b.md' },
    ])
  })

  it('finds a quoted path with spaces, and its last part alone', () => {
    expect(found("open '/Users/me/My Notes.md' now")).toEqual([
      { path: '/Users/me/My Notes.md', text: '/Users/me/My Notes.md' },
      { path: 'Notes.md', text: 'Notes.md' },
    ])
  })

  it('stops before punctuation that ends a sentence', () => {
    expect(found('Updated README.md. Next, notes.md, then todo.md!')).toEqual([
      { path: 'README.md', text: 'README.md' },
      { path: 'notes.md', text: 'notes.md' },
      { path: 'todo.md', text: 'todo.md' },
    ])
  })

  it('finds a path given to an option', () => {
    expect(found('--file=docs/plan.md')).toEqual([{ path: 'docs/plan.md', text: 'docs/plan.md' }])
  })

  it('finds names in other scripts', () => {
    expect(found('写好了 文档/计划.md')).toEqual([{ path: '文档/计划.md', text: '文档/计划.md' }])
  })

  it('leaves out other files, parts of names and web addresses', () => {
    expect(found('a.mdx b.md.bak notes.md5 https://example.com/README.md x.txt')).toEqual([])
  })
})

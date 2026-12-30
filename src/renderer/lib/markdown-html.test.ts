import { expect, it } from 'vitest'
import { markdownHtml } from './markdown-html'

it('shows the Markdown agents write, with tables, tasks and code', () => {
  expect(markdownHtml('# Title\n\nSome **bold** and `code`.')).toBe(
    '<h1>Title</h1>\n<p>Some <strong>bold</strong> and <code>code</code>.</p>',
  )
  expect(markdownHtml('| a | b |\n| - | -: |\n| 1 | 2 |')).toContain('<td align="right">2</td>')
  expect(markdownHtml('- [x] done\n- [ ] not yet')).toContain('checked=""')
  expect(markdownHtml('```ts\nconst a = 1\n```')).toBe(
    '<pre><code class="language-ts">const a = 1\n</code></pre>',
  )
  expect(markdownHtml('see https://hoot.test/a')).toContain('href="https://hoot.test/a"')
})

it('ends emphasis beside Chinese, Japanese and Korean text', () => {
  expect(markdownHtml('**结论：**可以做')).toBe('<p><strong>结论：</strong>可以做</p>')
  expect(markdownHtml('请先看**“说明”**再继续')).toBe('<p>请先看<strong>“说明”</strong>再继续</p>')
})

it('strikes out what is between two tildes, not between one', () => {
  expect(markdownHtml('3~5天，10~20天')).toBe('<p>3~5天，10~20天</p>')
  expect(markdownHtml('~~old~~ new')).toBe('<p><del>old</del> new</p>')
})

it('shows tags as text, so that the only elements are those of Markdown', () => {
  expect(markdownHtml('a <img src="a.png"> b')).toBe('<p>a &lt;img src=&quot;a.png&quot;&gt; b</p>')
  expect(markdownHtml('<script>alert(1)</script>')).toBe(
    '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
  )
})

it('has pictures by where they are, and tables with the Markdown they are written in', () => {
  expect(markdownHtml('![A picture](docs/a.png)')).toBe(
    '<p><img src="docs/a.png" alt="A picture" /></p>',
  )
  const table = '| a | b |\n| - | - |\n| "1" | `2` |'
  const attribute = `data-markdown="${table.replaceAll('"', '&quot;')}"`
  expect(markdownHtml(table)).toContain(`<table ${attribute}>`)
  // Without what the list or the quote it is in puts before its lines.
  expect(markdownHtml(table.replace(/^/gm, '> '))).toContain(attribute)
})

it('tells the callouts from other quotes', () => {
  expect(markdownHtml('> [!NOTE]\n> Mind **this**.')).toBe(
    '<blockquote data-callout="note">\n<p>Mind <strong>this</strong>.</p>\n</blockquote>',
  )
  expect(markdownHtml('> [!warning] Mind this.')).toContain(
    '<blockquote data-callout="warning">\n<p>Mind this.</p>',
  )
  expect(markdownHtml('> [!TIP]\n>\n> - one')).toBe(
    '<blockquote data-callout="tip">\n\n<ul>\n<li>one</li>\n</ul>\n</blockquote>',
  )
  expect(markdownHtml('> [!OTHER]\n> Mind this.')).toContain('<blockquote>\n<p>[!OTHER]')
  expect(markdownHtml('[!NOTE] Mind this.')).toBe('<p>[!NOTE] Mind this.</p>')
})

it('has where links lead as it is written, to files too', () => {
  expect(markdownHtml('[app](app.ts:12)')).toBe('<p><a href="app.ts:12">app</a></p>')
  expect(markdownHtml('[app](file:///tmp/a.ts)')).toBe('<p><a href="file:///tmp/a.ts">app</a></p>')
})

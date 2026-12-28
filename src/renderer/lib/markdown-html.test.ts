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

it('shows tags as text, and a picture as a link to it, so that nothing loads by itself', () => {
  expect(markdownHtml('a <img src="a.png"> b')).toBe('<p>a &lt;img src=&quot;a.png&quot;&gt; b</p>')
  expect(markdownHtml('<script>alert(1)</script>')).toBe(
    '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
  )
  expect(markdownHtml('![A picture](https://hoot.test/a.png)')).toBe(
    '<p>!<a href="https://hoot.test/a.png">A picture</a></p>',
  )
})

it('links nowhere that would run something', () => {
  expect(markdownHtml('[click](javascript:alert(1))')).toBe('<p><a href="">click</a></p>')
})

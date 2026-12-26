import { describe, expect, it } from 'vitest'
import { documentAddresses, mayHaveAddress, namesFinder } from './document-addresses'

/** The addresses of `text`, each with what it is written in; where each is, is checked. */
function addressesOf(text: string): [string, string][] {
  return documentAddresses(text).map(({ start, end, written, form }) => {
    expect(text.slice(start, end)).toBe(written)
    return [written, form]
  })
}

/** Whether a document may have an address with one of `names` in it. */
const mayName = (text: string, ...names: string[]) => mayHaveAddress(text, namesFinder(names))

describe('documentAddresses', () => {
  it('finds those of links, pictures and definitions', () => {
    const text = [
      '# Notes',
      '',
      '![Chart](chart.png "Chart") and [plan](<my plan.md>), [again][plan].',
      '',
      '[![Logo](logo(1).png)](docs/a\\_b.md#top)',
      '',
      '[plan]: ../plan.md',
      '[^1]: [Source](source.md)',
      '',
      'Text[^1]',
    ].join('\n')
    expect(addressesOf(text)).toEqual([
      ['chart.png', 'bare'],
      ['my plan.md', 'bracketed'],
      ['logo(1).png', 'bare'],
      ['docs/a\\_b.md#top', 'bare'],
      ['../plan.md', 'bare'],
      ['source.md', 'bare'],
    ])
  })

  it('finds them wherever they are in the document', () => {
    const text = [
      '> - [a](a.md)',
      '>   1.\t[b](b.md)',
      '',
      '| Name | Picture |',
      '| - | - |',
      '| [c](c\\|d.md) | ![e](e.png) |',
      '',
      '[f](',
      '  f.md',
      '  "F")',
    ].join('\r\n')
    expect(addressesOf(text).map(([written]) => written)).toEqual([
      'a.md',
      'b.md',
      'c\\|d.md',
      'e.png',
      'f.md',
    ])
  })

  it('finds those of tags', () => {
    const text = [
      '<p align="center">',
      '  <a class=x href="a.md"><img',
      "    src='my pictures/a.png' data-src='no.png'></a>",
      '</p>',
      '',
      'Text <img alt="a > b" src=b.png width=10> and <a href="">none</a>',
      '',
      '<source srcset="c.png, d.png 2x">',
      '<!-- <img src="no.png"> -->',
    ].join('\n')
    expect(addressesOf(text)).toEqual(
      ['a.md', 'my pictures/a.png', 'b.png', 'c.png', 'd.png'].map((written) => [written, 'html']),
    )
  })

  it('finds none in code', () => {
    const text = [
      'The link `[a](a.md)` and <code>b</code>.',
      '',
      '```md',
      '![c](c.png)',
      '<img src="d.png">',
      '```',
      '',
      '    [e](e.md)',
      '',
      '\\[f](f.md) and [g] (g.md)',
    ].join('\n')
    expect(addressesOf(text)).toEqual([])
  })
})

describe('mayHaveAddress', () => {
  it('tells documents that may have an address with a name in it', () => {
    expect(mayName('![a](images/周报 1.png)', '周报 1.png')).toBe(true)
    expect(mayName('![a](images/%E5%91%A8%E6%8A%A5%201.png)', '周报 1.png')).toBe(true)
    expect(mayName('[a]: <../Images/a.png>', 'images')).toBe(true)
    expect(mayName('[a](x\\(1\\)/r&amp;d.md)', 'x(1)')).toBe(true)
    expect(mayName('[a](x\\(1\\)/r&amp;d.md)', 'r&d.md')).toBe(true)
    expect(mayName('[a](cafe\u0301.md)', 'caf\u00e9.md')).toBe(true)
    expect(mayName('one [a](b.md), two [c](d.md)', 'x.md', 'a b.md', 'd.md')).toBe(true)
  })

  it('finds it wherever an address can be', () => {
    expect(mayName('<img\n  src="docs/a_b.png">', 'a_b.png')).toBe(true)
    expect(mayName('<source srcset="a.png 1x,\n  docs/b.png 2x">', 'b.png')).toBe(true)
    expect(mayName('[a](a.md) [b](\n  docs/b.md)', 'docs')).toBe(true)
    expect(mayName('> [a](\n> docs/a.md)', 'docs')).toBe(true)
    expect(mayName('> <img srcset="a.png 1x,\n>   docs/b.png 2x">', 'docs')).toBe(true)
  })

  it('leaves out those that have none', () => {
    const text = 'The docs are in docs/, see [there](https://example.com).'
    expect(mayName(text, 'docs')).toBe(false)
    expect(mayName('[a](x.md)\n\nplan.md', 'plan.md')).toBe(false)
    expect(mayName('![a](<Screenshot 2026-12-01 1.png>)', 'Screenshot 2026-12-01 2.png')).toBe(
      false,
    )
    expect(mayHaveAddress('No links here: plan.md', () => true)).toBe(false)
  })

  it('takes a name that no word tells for one that any may have', () => {
    for (const name of ['…', '&amp;', '50%25.md', '\\(']) {
      expect(mayName('[a](x.md)', name)).toBe(true)
    }
  })
})

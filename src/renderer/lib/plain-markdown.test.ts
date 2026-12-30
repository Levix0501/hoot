import { expect, it } from 'vitest'
import { onOneLine, unmarked } from './plain-markdown'

it('has what a text of Markdown says on one line, without its marks', () => {
  const text = [
    '# How **owls** hunt',
    '',
    '![An owl](owl.png) They hunt',
    '- at `night`, see [the list](https://owls.dev/a_b)',
    '1. > *quietly*, by snake_case',
  ].join('\n')
  expect(onOneLine(text)).toBe(
    'How owls hunt An owl They hunt at night, see the list quietly, by snake_case',
  )
})

it('leaves code as it is, and what only looks like a mark', () => {
  expect(unmarked('**Have `*_test.go` and `a__b` pass**')).toBe('Have *_test.go and a__b pass')
  expect(unmarked('Change `button.tsx`, __all__ of it')).toBe('Change button.tsx, all of it')
  expect(unmarked('Change __init__.py and *.ts')).toBe('Change __init__.py and *.ts')
})

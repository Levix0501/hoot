// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { passageRange } from './quote-passage'

it('finds a passage across the text of what was written, the last time it is there', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>See the <strong>cache</strong>.</p><p>And the cache again.</p>'
  const range = passageRange(root, 'the cache')
  expect(range?.toString()).toBe('the cache')
  expect(range?.startContainer.textContent).toBe('And the cache again.')
  expect(passageRange(root, 'missing')).toBeNull()
})

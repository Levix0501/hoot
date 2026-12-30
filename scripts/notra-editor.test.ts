import { describe, expect, it } from 'vitest'
import hoot from '../package.json'
import editor from '../packages/notra-editor/package.json'

describe('packages/notra-editor', () => {
  // pnpm only links the package, so what it depends on comes from Hoot's own
  // install, and Hoot's package.json names each of its dependencies again.
  it('gets the versions it asks for from the install of Hoot', () => {
    expect(hoot.devDependencies).toMatchObject({
      ...editor.dependencies,
      ...editor.devDependencies,
    })
  })
})

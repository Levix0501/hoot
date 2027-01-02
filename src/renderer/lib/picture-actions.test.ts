// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { nameToSave } from './picture-actions'

describe('nameToSave', () => {
  it('names an enlarged diagram after its own name, as an SVG', () => {
    expect(
      nameToSave({ src: 'blob:x', name: 'Diagram', path: null }, 'image/svg+xml', 'Image'),
    ).toBe('Diagram.svg')
  })

  it('falls back to the unnamed stem for a picture with no name', () => {
    expect(nameToSave({ src: 'blob:x', name: '', path: null }, 'image/png', 'Image')).toBe(
      'Image.png',
    )
  })

  it('keeps the stem of a file picture and takes the extension of its current type', () => {
    const picture = { src: 'x', name: 'shot.png', path: '/me/shot.png' }
    expect(nameToSave(picture, 'image/png', 'Image')).toBe('shot.png')
    expect(nameToSave(picture, 'image/jpeg', 'Image')).toBe('shot.jpg')
  })
})

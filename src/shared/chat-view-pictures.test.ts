import { describe, expect, it } from 'vitest'
import { isChatPicture, picturesOf, withPictures } from './chat-view-pictures'

describe('the pictures of a message', () => {
  it('are named after its text, and told from it again', () => {
    const message = withPictures('What is wrong?', ['/me/a.png', '/me/a shot.JPG'])
    expect(message).toBe('What is wrong? @/me/a.png @"/me/a shot.JPG"')
    // Also of one being written: with a space at its end, of pictures alone, without any.
    for (const [text, pictures] of [
      ['What is wrong?', ['/me/a.png', '/me/a shot.JPG']],
      ['one\ntwo ', ['C:\\Users\\me\\a.webp']],
      ['', ['/me/截屏2026-12-28 13.41.07.png']],
      ['', []],
      ['/review', ['/me/a.gif']],
    ] as [string, string[]][]) {
      expect(picturesOf(withPictures(text, pictures))).toEqual({ text, pictures })
    }
  })

  it('are none of the files it names for something else', () => {
    for (const text of [
      'Read @/me/a.ts',
      'See @src/a.png',
      'me@/me/a.png',
      '@/me/a.png is wrong',
    ]) {
      expect(picturesOf(text)).toEqual({ text, pictures: [] })
    }
    expect(['/a/b.svg', 'a.png', '/a/"b".png', '/a/b.mp4', '/a/png'].some(isChatPicture)).toBe(
      false,
    )
  })
})

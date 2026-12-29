import { describe, expect, it } from 'vitest'
import {
  isChatPicture,
  picturesOf,
  toolPictureOf,
  toolPictureUrl,
  withPictures,
} from './chat-view-pictures'
import { issueMediaUrl } from './issue-media'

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

it('has a picture a tool gave back go by its call, whatever the ids are made of', () => {
  const picture = { sessionId: '6f-a1', call: 'toolu_1', index: 2 }
  expect(toolPictureUrl(picture)).toBe('hoot-media://chat/6f-a1/toolu_1/2')
  for (const call of ['turn 1/item?2', 'msg_1/call#1/é%2F', '搜索']) {
    expect(toolPictureOf(toolPictureUrl({ ...picture, call }))).toEqual({ ...picture, call })
  }
  for (const address of [
    issueMediaUrl(null, '/me/chat/a.png'),
    'hoot-media://chat/6f-a1/toolu_1',
    'hoot-media://chat/6f-a1/toolu_1/x',
    'hoot-media://chat/6f-a1/%/0',
  ]) {
    expect(toolPictureOf(address)).toBeNull()
  }
})

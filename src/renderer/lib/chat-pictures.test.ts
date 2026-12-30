import { describe, expect, it } from 'vitest'
import type { ChatViewItem, ToolCall } from '../../shared/chat-view'
import { chatPictures, filePicture, pictureAt, shownFile, toolPictures } from './chat-pictures'

function call(id: string, more: Partial<ToolCall> = {}): ToolCall {
  return {
    id,
    name: 'Read',
    subject: '',
    file: null,
    lines: null,
    status: 'done',
    parts: [],
    ...more,
  }
}

describe('the pictures of a chat', () => {
  it('are those of the messages and of the tools, in the order they come, each once', () => {
    const items: ChatViewItem[] = [
      { kind: 'message', id: '1', text: 'Like this? @/me/a.png @"/me/b c.jpg"' },
      { kind: 'calls', id: '2', calls: [call('x', { pictures: 2 }), call('y')] },
      { kind: 'prose', id: '3', text: 'Yes.' },
      { kind: 'message', id: '4', text: '@/me/a.png' },
      { kind: 'prose', id: '5', text: '![So](/me/so.png)' },
    ]
    const pictures = chatPictures('s', items, (text) =>
      text.startsWith('!') ? [filePicture('/me/so.png')] : [],
    )
    expect(pictures.map(({ src }) => src)).toEqual([
      'hoot-media://local/path/%2Fme%2Fa.png',
      'hoot-media://local/path/%2Fme%2Fb%20c.jpg',
      'hoot-media://chat/s/x/0',
      'hoot-media://chat/s/x/1',
      'hoot-media://local/path/%2Fme%2Fso.png',
    ])
    expect(pictures[1]).toMatchObject({ name: 'b c.jpg', path: '/me/b c.jpg' })
  })

  it('know the file a tool read them from, unless that is no picture itself', () => {
    const [shot] = toolPictures('s', [call('x', { file: '/me/shot.png', pictures: 1 })])
    expect(shot).toMatchObject({ name: 'shot.png', path: '/me/shot.png' })
    const [page] = toolPictures('s', [
      call('x', { file: '/me/paper.pdf', subject: '/me/paper.pdf', pictures: 1 }),
    ])
    expect(page).toMatchObject({ name: '/me/paper.pdf', path: null })
  })

  it('are told apart from their files, which can have changed since a tool read them', () => {
    const [read] = toolPictures('s', [call('x', { file: '/me/shot.png', pictures: 1 })])
    expect(shownFile(read!)).toBe(null)
    expect(shownFile(filePicture('/me/shot.png'))).toBe('/me/shot.png')
  })

  it('are known by their addresses alone where they are in no message, nor of a call', () => {
    expect(pictureAt(filePicture('/me/a b.png').src)).toEqual(filePicture('/me/a b.png'))
    expect(pictureAt('hoot-media://chat/s/x/0')).toEqual({
      src: 'hoot-media://chat/s/x/0',
      name: '',
      path: null,
    })
  })
})

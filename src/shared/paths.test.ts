import { describe, expect, it } from 'vitest'
import { displayPath, folderName } from './paths'
import { remotePath } from './remote'

describe('displayPath', () => {
  const home = '/Users/me'

  it('writes the home directory as ~', () => {
    expect(displayPath('/Users/me/Desktop/code/workflow', home)).toBe('~/Desktop/code/workflow')
    expect(displayPath('/Users/me', home)).toBe('~')
  })

  it('writes a path outside the home directory in full', () => {
    expect(displayPath('/Volumes/work/hoot', home)).toBe('/Volumes/work/hoot')
    expect(displayPath('/Users/me-other/hoot', home)).toBe('/Users/me-other/hoot')
    expect(displayPath('/Users', home)).toBe('/Users')
  })
})

describe('folderName', () => {
  const computer = 'ab'.repeat(32)

  it('takes the last part of a path, on any system', () => {
    expect(folderName('/Users/me/code/hoot')).toBe('hoot')
    expect(folderName('/Users/me/code/hoot/')).toBe('hoot')
    expect(folderName('C:\\Users\\me\\code\\hoot')).toBe('hoot')
    expect(folderName('D:\\')).toBe('D:')
    expect(folderName('\\\\server\\share\\hoot')).toBe('hoot')
  })

  it('takes the last part of the path another computer has for its folder', () => {
    expect(folderName(remotePath(computer, '/Users/me/code/hoot'))).toBe('hoot')
    expect(folderName(remotePath(computer, 'C:\\Users\\me\\.hoot\\worktrees\\hoot\\feat'))).toBe(
      'feat',
    )
    expect(folderName(remotePath(computer, 'D:\\'))).toBe('D:')
  })

  it('keeps a root without parts as it is', () => {
    expect(folderName('/')).toBe('/')
    expect(folderName(remotePath(computer, '/'))).toBe('/')
  })
})

import { describe, expect, it } from 'vitest'
import { fileManagerName, trashName } from './file-manager'

describe('fileManagerName', () => {
  it('is File Explorer on Windows and Finder on macOS', () => {
    expect(fileManagerName('win32')).toBe('File Explorer')
    expect(fileManagerName('darwin')).toBe('Finder')
  })
})

describe('trashName', () => {
  it('is the Recycle Bin on Windows and the Trash elsewhere', () => {
    expect(trashName('win32')).toBe('Recycle Bin')
    expect(trashName('darwin')).toBe('Trash')
    expect(trashName('linux')).toBe('Trash')
  })
})

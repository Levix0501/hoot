import { describe, expect, it } from 'vitest'
import { firstLine, updateButtonState, type UpdateState } from './updates'

const version = '0.8.1'
const downloading: UpdateState = { kind: 'downloading', version, percent: 40, replacing: false }

/** What the update button is for in a state, and whether the user asked for the update. */
const buttonOf = (state: UpdateState, asked = false) =>
  updateButtonState({ state, check: { kind: 'finished' }, asked, automatic: true })

describe('updateButtonState', () => {
  it('is for no button until Hoot can restart into a version it downloads by itself', () => {
    expect(buttonOf({ kind: 'none' })).toBeNull()
    expect(buttonOf(downloading)).toBeNull()
    expect(buttonOf({ kind: 'downloaded', version })).toBe('restart')
  })

  it('stays for restarting while a later version takes the place of the one downloaded', () => {
    expect(buttonOf({ ...downloading, replacing: true })).toBe('restart')
  })

  it('is for downloading a version that does not download by itself', () => {
    expect(buttonOf({ kind: 'available', version })).toBe('update')
  })

  it('tells what Hoot is doing once it is asked for the update', () => {
    expect(buttonOf({ kind: 'available', version }, true)).toBe('checking')
    expect(buttonOf({ kind: 'downloaded', version }, true)).toBe('checking')
    expect(buttonOf(downloading, true)).toBe('downloading')
    expect(buttonOf({ ...downloading, replacing: true }, true)).toBe('downloading')
    expect(buttonOf({ kind: 'restarting', version })).toBe('restarting')
  })
})

describe('firstLine', () => {
  it('is what comes before the first line break', () => {
    expect(firstLine('404 Not Found\nHeaders: {"server":"GitHub.com"}\nat fetch')).toBe(
      '404 Not Found',
    )
  })

  it('leaves out the carriage return of a Windows line break', () => {
    expect(firstLine('404 Not Found\r\nHeaders: {}')).toBe('404 Not Found')
  })

  it('is the whole message when it has one line, and nothing for none', () => {
    expect(firstLine('net::ERR_INTERNET_DISCONNECTED')).toBe('net::ERR_INTERNET_DISCONNECTED')
    expect(firstLine('')).toBe('')
  })
})

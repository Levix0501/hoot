import { describe, expect, it } from 'vitest'
import {
  ConsoleLog,
  KEPT_MESSAGES,
  MESSAGE_LENGTH,
  consoleLevel,
  failedRequestText,
  failedResponseText,
  messageSource,
} from './console-log'

describe('ConsoleLog', () => {
  it('lists errors and warnings, or with all every message, oldest first', () => {
    const log = new ConsoleLog()
    log.add('info', 'started', null)
    log.add('error', 'broken', 'http://localhost:5173/app.js:3')
    log.add('debug', 'details', null)
    log.add('warning', 'careful', null)
    expect(log.list(false, 100)).toEqual({
      messages: [
        { level: 'error', text: 'broken', source: 'http://localhost:5173/app.js:3', count: 1 },
        { level: 'warning', text: 'careful', source: null, count: 1 },
      ],
      earlier: 0,
    })
    expect(log.list(true, 100).messages.map((message) => message.text)).toEqual([
      'started',
      'broken',
      'details',
      'careful',
    ])
  })

  it('counts a message logged again right after itself, from the same place, once more', () => {
    const log = new ConsoleLog()
    log.add('error', 'again', 'a.js:1')
    log.add('error', 'again', 'a.js:1')
    log.add('error', 'again', 'b.js:1')
    log.add('warning', 'again', 'b.js:1')
    log.add('warning', 'again', 'b.js:1')
    log.add('error', 'again', 'a.js:1')
    expect(
      log.list(false, 100).messages.map(({ source, level, count }) => [level, source, count]),
    ).toEqual([
      ['error', 'a.js:1', 2],
      ['error', 'b.js:1', 1],
      ['warning', 'b.js:1', 2],
      ['error', 'a.js:1', 1],
    ])
  })

  it('gives the last messages, and how many earlier ones it leaves out', () => {
    const log = new ConsoleLog()
    for (let index = 0; index < 5; index++) log.add('error', `error ${index}`, null)
    for (let index = 0; index < 3; index++) log.add('info', `info ${index}`, null)
    expect(log.list(false, 2)).toEqual({
      messages: [
        { level: 'error', text: 'error 3', source: null, count: 1 },
        { level: 'error', text: 'error 4', source: null, count: 1 },
      ],
      earlier: 3,
    })
    const all = log.list(true, 4)
    expect(all.messages.map((message) => message.text)).toEqual([
      'error 4',
      'info 0',
      'info 1',
      'info 2',
    ])
    expect(all.earlier).toBe(4)
  })

  it('keeps its errors and warnings while a page logs much else, and counts those it lets go', () => {
    const log = new ConsoleLog()
    log.add('error', 'first error', null)
    for (let index = 0; index < KEPT_MESSAGES + 10; index++) log.add('info', `info ${index}`, null)
    expect(log.list(false, 100).messages.map((message) => message.text)).toEqual(['first error'])
    const all = log.list(true, KEPT_MESSAGES + 100)
    expect(all.messages).toHaveLength(KEPT_MESSAGES + 1)
    expect(all.messages[1]?.text).toBe('info 10')
    expect(all.earlier).toBe(10)
    for (let index = 0; index < KEPT_MESSAGES; index++) log.add('error', `error ${index}`, null)
    const errors = log.list(false, KEPT_MESSAGES)
    expect(errors.messages[0]?.text).toBe('error 0')
    expect(errors.earlier).toBe(1)
  })

  it('cuts a long message', () => {
    const log = new ConsoleLog()
    log.add('error', 'x'.repeat(MESSAGE_LENGTH + 1), null)
    log.add('error', 'y'.repeat(MESSAGE_LENGTH), null)
    const [cut, whole] = log.list(false, 100).messages
    expect(cut?.text).toBe(`${'x'.repeat(MESSAGE_LENGTH - 1)}…`)
    expect(whole?.text).toBe('y'.repeat(MESSAGE_LENGTH))
  })

  it('forgets every message as the page loads again', () => {
    const log = new ConsoleLog()
    for (let index = 0; index < KEPT_MESSAGES + 1; index++) log.add('error', `error ${index}`, null)
    log.clear()
    expect(log.list(true, 100)).toEqual({ messages: [], earlier: 0 })
    log.add('error', `error ${KEPT_MESSAGES}`, null)
    expect(log.list(false, 100).messages).toEqual([
      { level: 'error', text: `error ${KEPT_MESSAGES}`, source: null, count: 1 },
    ])
  })
})

describe('what a page logged, as Chrome says it', () => {
  it('takes the levels Electron names, and no other', () => {
    expect(['error', 'warning', 'info', 'debug', 'log', 3, null].map(consoleLevel)).toEqual([
      'error',
      'warning',
      'info',
      'debug',
      null,
      null,
      null,
    ])
  })

  it('says where a message was logged', () => {
    expect(messageSource('http://localhost:5173/src/App.tsx', 12)).toBe(
      'http://localhost:5173/src/App.tsx:12',
    )
    expect(messageSource('http://localhost:5173/', 0)).toBe('http://localhost:5173/')
    expect(messageSource('', 4)).toBeNull()
  })

  it('says why a resource did not load', () => {
    expect(failedResponseText(404)).toBe(
      'Failed to load resource: the server responded with a status of 404 (Not Found)',
    )
    expect(failedResponseText(599)).toBe(
      'Failed to load resource: the server responded with a status of 599',
    )
    expect(failedRequestText('net::ERR_CONNECTION_REFUSED')).toBe(
      'Failed to load resource: net::ERR_CONNECTION_REFUSED',
    )
  })
})

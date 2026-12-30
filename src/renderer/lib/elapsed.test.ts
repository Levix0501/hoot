import { afterEach, describe, expect, it } from 'vitest'
import type { ToolCall } from '../../shared/chat-view'
import { en } from '../../shared/i18n/en'
import { showMessages } from '../../shared/i18n/messages'
import { zhCN } from '../../shared/i18n/zh-cn'
import { durationText, stepTimeText, timeOf } from './elapsed'

afterEach(() => showMessages('en', en))

const texts = (...seconds: number[]) => seconds.map((count) => durationText(count * 1_000))

describe('durationText', () => {
  it('says how long something took in the seconds that are over, in as few units as tell it', () => {
    expect(texts(0, 0.4, 4.5, 59, 59.6)).toEqual(['0s', '0s', '4s', '59s', '59s'])
    expect(texts(60, 84, 3_599)).toEqual(['1m', '1m 24s', '59m 59s'])
    expect(texts(3_600, 7_530)).toEqual(['1h', '2h 5m'])
    // As from a clock that was set back.
    expect(texts(-3)).toEqual(['0s'])
    showMessages('zh-CN', zhCN)
    expect(texts(4, 84)).toEqual(['4 秒', '1 分钟 24 秒'])
  })
})

/** How long steps took that are done. */
const took = (...times: number[]) => times.map((ms) => stepTimeText(ms, false))

describe('stepTimeText', () => {
  it('says how long a step took more closely the shorter that was', () => {
    expect(took(7, 377.4, 999)).toEqual(['7ms', '377ms', '999ms'])
    expect(took(1_000, 3_390, 59_990)).toEqual(['1.0s', '3.3s', '59.9s'])
    expect(took(60_000, 125_400, 3_599_000)).toEqual(['1m 00s', '2m 05s', '59m 59s'])
    expect(took(3_600_000, 11_520_000)).toEqual(['1h 0m', '3h 12m'])
  })

  it('counts one that goes on in tenths of a second from the start', () => {
    expect([100, 990, 1_000].map((ms) => stepTimeText(ms, true))).toEqual(['0.1s', '0.9s', '1.0s'])
    showMessages('de', en)
    expect(stepTimeText(4_200, true)).toBe('4,2s')
  })
})

const call = (began?: number, ended?: number, status: ToolCall['status'] = 'done') => ({
  status,
  began,
  ended,
})
const running = (began?: number) => call(began, undefined, 'running')

describe('timeOf', () => {
  it('is how long all of them took, without what is between them, and what they did at once only once', () => {
    expect(timeOf([call(0, 2_000), call(5_000, 6_000, 'failed')], 0)).toEqual({
      ms: 3_000,
      since: null,
    })
    expect(timeOf([call(0, 4_000), call(1_000, 2_000), call(3_000, 9_000)], 0).ms).toBe(9_000)
    // Not of those that nothing is known of.
    expect(timeOf([call(), call(1_000), call(2_000, 3_000)], null).ms).toBe(1_000)
    expect(timeOf([], 0)).toEqual({ ms: 0, since: null })
  })

  it('goes on while one of them runs, and the agent works', () => {
    const calls = [call(0, 2_000), running(5_000)]
    expect(timeOf(calls, 0)).toEqual({ ms: 2_000, since: 5_000 })
    expect(timeOf(calls, null)).toEqual({ ms: 2_000, since: null })
    // The user was asked something in it until then.
    expect(timeOf(calls, 9_000)).toEqual({ ms: 2_000, since: 9_000 })
    expect(timeOf([running(), running(5_000), running(7_000)], 0)).toEqual({
      ms: 2_000,
      since: 7_000,
    })
    // One that began at once with it is done.
    expect(timeOf([running(5_000), call(5_000, 8_000)], 0)).toEqual({ ms: 3_000, since: 8_000 })
  })
})

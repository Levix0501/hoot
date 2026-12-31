import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_LANGUAGE } from '../../shared/i18n/languages'
import { setLanguage } from '../../shared/i18n/set-language'
import { formatGigabytes, formatPercent } from './usage'

const GB = 1_024 ** 3

afterEach(() => setLanguage(DEFAULT_LANGUAGE))

describe('formatGigabytes', () => {
  it('shows GB with a decimal, as 1024³ bytes', () => {
    expect(formatGigabytes(0)).toBe('0.0GB')
    expect(formatGigabytes(0.36 * GB)).toBe('0.4GB')
    expect(formatGigabytes(20.61 * GB)).toBe('20.6GB')
    expect(formatGigabytes(128 * GB)).toBe('128.0GB')
  })

  it('leaves out a decimal that is none where the amount does not change', () => {
    expect(formatGigabytes(24 * GB, true)).toBe('24GB')
    expect(formatGigabytes(15.84 * GB, true)).toBe('15.8GB')
  })
})

describe('formatPercent', () => {
  it('rounds to a whole percent', () => {
    expect([0, 62.4, 99.5].map(formatPercent)).toEqual(['0%', '62%', '100%'])
  })
})

it("writes both as the interface's language does", async () => {
  await setLanguage('de')
  expect(formatGigabytes(20.61 * GB)).toBe('20,6\u00a0GB')
  expect(formatPercent(62.4)).toBe('62\u00a0%')
})

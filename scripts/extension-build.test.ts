import { describe, expect, it } from 'vitest'
import translate from '../src/extensions/translate/manifest.json'
import { extensionId, extensionVersion } from './extension-build'

describe('extensionId', () => {
  it('is the id Chromium gives an extension with the key', () => {
    expect(extensionId(translate.key)).toBe('pbdhohgfehmhhabfnkkgeipehbhcfakn')
  })
})

/** The files of an extension, one of them as `popup` says. */
const files = (popup: string) =>
  new Map([
    ['worker.js', Buffer.from('worker')],
    ['popup.html', Buffer.from(popup)],
  ])

describe('extensionVersion', () => {
  it('has the version of Hoot, and changes with the files alone', () => {
    const version = extensionVersion('0.6.0', files('a'))
    expect(version).toMatch(/^0\.6\.0\.\d{1,5}$/)
    expect(extensionVersion('0.6.0', new Map([...files('a')].toReversed()))).toBe(version)
    expect(extensionVersion('0.6.0', files('b'))).not.toBe(version)
  })

  it('is of numbers alone, as Chromium wants it, also in a version before a release', () => {
    expect(extensionVersion('0.7.0-alpha.3', files('a'))).toMatch(/^0\.7\.0\.\d{1,5}$/)
  })
})

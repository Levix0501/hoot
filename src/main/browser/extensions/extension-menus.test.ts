import { describe, expect, it } from 'vitest'
import {
  itemsFor,
  withChanges,
  withItem,
  withoutItem,
  withPicked,
  type MenuItem,
  type MenuTarget,
} from './extension-menus'

const page: MenuTarget = {
  pageURL: 'https://example.com/docs',
  frameURL: '',
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  selectionText: '',
  isEditable: false,
}

/** Items of an extension, by their ids and what each has beside a title. */
function items(all: Record<string, Partial<MenuItem>>): MenuItem[] {
  return Object.entries(all).map(([id, item]) => ({ id, title: id, ...item }))
}

const ids = (list: readonly MenuItem[]) => list.map(({ id }) => id)

describe('withItem', () => {
  it('adds an item, whose id is free and whose parent is there', () => {
    const list = items({ a: {} })
    expect(ids(withItem(list, { id: 'b', parentId: 'a' }))).toEqual(['a', 'b'])
    expect(() => withItem(list, { id: 'a' })).toThrow('duplicate id a')
    expect(() => withItem(list, { id: 'b', parentId: 'none' })).toThrow('item with id none')
  })
})

describe('withChanges', () => {
  it('changes what is given of an item', () => {
    const list = items({ a: { checked: true }, b: {} })
    expect(withChanges(list, 'a', { title: 'New', checked: null })).toEqual([
      { id: 'a', title: 'New', checked: true },
      { id: 'b', title: 'b' },
    ])
    expect(() => withChanges(list, 'none', { title: 'New' })).toThrow('item with id none')
  })

  it('puts no item under itself, nor under one that is not there', () => {
    const list = items({ a: {}, b: { parentId: 'a' }, c: { parentId: 'b' } })
    expect(withChanges(list, 'c', { parentId: 'a' })[2]).toMatchObject({ parentId: 'a' })
    for (const parentId of ['a', 'c', 'none']) {
      expect(() => withChanges(list, 'a', { parentId })).toThrow('Cannot find menu item')
    }
  })
})

describe('withoutItem', () => {
  it('removes an item with those under it', () => {
    const list = items({ a: {}, b: { parentId: 'a' }, c: { parentId: 'b' }, d: {} })
    expect(ids(withoutItem(list, 'a'))).toEqual(['d'])
    expect(ids(withoutItem(list, 'c'))).toEqual(['a', 'b', 'd'])
  })
})

describe('withPicked', () => {
  it('turns a checkbox over', () => {
    const list = items({ a: { type: 'checkbox' }, b: { type: 'checkbox' } })
    const once = withPicked(list, list[0]!)
    expect(once.map(({ checked }) => checked)).toEqual([true, undefined])
    expect(withPicked(once, once[0]!)[0]!.checked).toBe(false)
  })

  it('has one radio item on, of those beside it', () => {
    const list = items({
      a: { type: 'radio', checked: true },
      b: { type: 'radio' },
      menu: {},
      c: { type: 'radio', checked: true, parentId: 'menu' },
    })
    const picked = withPicked(list, list[1]!)
    expect(ids(picked.filter(({ checked }) => checked))).toEqual(['b', 'c'])
  })
})

describe('itemsFor', () => {
  it('has the items for what was pressed on: the page, unless they say another', () => {
    const list = items({
      page: {},
      link: { contexts: ['link'] },
      text: { contexts: ['selection', 'editable'] },
      image: { contexts: ['image'] },
      frame: { contexts: ['frame'] },
      all: { contexts: ['all'] },
    })
    const on = (target: Partial<MenuTarget>) => ids(itemsFor(list, { ...page, ...target }))
    expect(on({})).toEqual(['page', 'all'])
    expect(on({ linkURL: 'https://example.com/a' })).toEqual(['link', 'all'])
    expect(on({ selectionText: 'words' })).toEqual(['text', 'all'])
    expect(on({ isEditable: true })).toEqual(['text', 'all'])
    expect(on({ mediaType: 'image', srcURL: 'https://example.com/a.png' })).toEqual([
      'image',
      'all',
    ])
    expect(on({ frameURL: 'https://example.com/frame' })).toEqual(['page', 'frame', 'all'])
  })

  it('has those for the page, and for the link or the picture', () => {
    const list = items({
      here: { documentUrlPatterns: ['https://example.com/*'] },
      there: { documentUrlPatterns: ['https://other.com/*'] },
      link: { contexts: ['link'], targetUrlPatterns: ['https://other.com/*'] },
    })
    expect(ids(itemsFor(list, page))).toEqual(['here'])
    expect(ids(itemsFor(list, { ...page, linkURL: 'https://other.com/a' }))).toEqual(['link'])
    expect(ids(itemsFor(list, { ...page, linkURL: 'https://example.com/a' }))).toEqual([])
  })

  it('has those under an item, without the hidden', () => {
    const list = items({ a: {}, b: { parentId: 'a' }, c: { parentId: 'a', visible: false } })
    expect(ids(itemsFor(list, page))).toEqual(['a'])
    expect(ids(itemsFor(list, page, 'a'))).toEqual(['b'])
  })
})

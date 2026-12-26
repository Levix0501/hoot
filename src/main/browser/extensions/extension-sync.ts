import { z } from 'zod'
import { namespaceOf } from '../../../shared/extension-apis'
import { method, type ApiMethods, type TellEvent } from './extension-api'
import type { ExtensionData } from './extension-data'

/** An extension's items, each value as JSON. */
type Items = Readonly<Record<string, string>>

/** Chrome's limits, which extensions read too. */
const LIMITS = namespaceOf('storage.sync.get')!.constants as {
  QUOTA_BYTES: number
  QUOTA_BYTES_PER_ITEM: number
  MAX_ITEMS: number
}

const keyList = z.union([z.string(), z.array(z.string())])

/** The items an extension asks for: all of them, those it names, or those with what they are when there are none. */
const asked = z.union([keyList, z.record(z.string(), z.unknown())]).nullish()

/** The values of the items asked for. */
export function readItems(items: Items, keys: z.output<typeof asked>): Record<string, unknown> {
  const all = Object.fromEntries(
    Object.entries(items).map(([name, value]) => [name, JSON.parse(value) as unknown]),
  )
  if (keys == null) return all
  if (typeof keys === 'string' || Array.isArray(keys)) {
    return Object.fromEntries(Object.entries(all).filter(([name]) => [keys].flat().includes(name)))
  }
  return Object.fromEntries(
    Object.entries(keys).map(([name, missing]) => [
      name,
      Object.hasOwn(all, name) ? all[name] : missing,
    ]),
  )
}

/** How many bytes Chrome counts for an item. */
function bytesOf([name, value]: [string, string]): number {
  return Buffer.byteLength(name) + Buffer.byteLength(value)
}

function totalBytes(items: Items): number {
  return Object.entries(items).reduce((total, item) => total + bytesOf(item), 0)
}

/** Throws, as Chrome does, when an extension may not have `items` for what they were `before`. */
export function checkLimits(before: Items, items: Items): void {
  const changed = Object.entries(items).filter(([name, value]) => before[name] !== value)
  if (changed.some((item) => bytesOf(item) > LIMITS.QUOTA_BYTES_PER_ITEM)) {
    throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded')
  }
  const count = Object.keys(items).length
  if (count > LIMITS.MAX_ITEMS && count > Object.keys(before).length) {
    throw new Error('MAX_ITEMS quota exceeded')
  }
  const total = totalBytes(items)
  if (total > LIMITS.QUOTA_BYTES && total > totalBytes(before)) {
    throw new Error('QUOTA_BYTES quota exceeded')
  }
}

/**
 * `chrome.storage.sync`, which Electron lacks: what an extension keeps there
 * stays on this computer, with Chrome's limits.
 */
export class ExtensionSync {
  constructor(
    private readonly data: ExtensionData,
    private readonly tell: TellEvent,
  ) {}

  private items(id: string): Items {
    return this.data.get(id, 'sync') ?? {}
  }

  private write(id: string, items: Items): void {
    const before = this.items(id)
    checkLimits(before, items)
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {}
    for (const name of new Set([...Object.keys(before), ...Object.keys(items)])) {
      if (before[name] === items[name]) continue
      changes[name] = {
        ...(before[name] !== undefined && { oldValue: JSON.parse(before[name]) }),
        ...(items[name] !== undefined && { newValue: JSON.parse(items[name]) }),
      }
    }
    if (Object.keys(changes).length === 0) return
    this.data.set(id, { sync: { ...items } })
    this.tell('storage.sync.onChanged', () => [changes], id)
    this.tell('storage.onChanged', () => [changes, 'sync'], id)
  }

  readonly methods: ApiMethods = {
    'storage.sync.get': method([asked], ({ extension }, [keys]) =>
      readItems(this.items(extension.id), keys),
    ),
    'storage.sync.getKeys': ({ extension }) => Object.keys(this.items(extension.id)),
    'storage.sync.getBytesInUse': method([keyList.nullish()], ({ extension }, [keys]) => {
      const named = keys == null ? null : [keys].flat()
      return Object.entries(this.items(extension.id))
        .filter(([name]) => named === null || named.includes(name))
        .reduce((total, item) => total + bytesOf(item), 0)
    }),
    'storage.sync.set': method([z.record(z.string(), z.unknown())], ({ extension }, [added]) => {
      const written = Object.entries(added)
        .map(([name, value]) => [name, JSON.stringify(value)] as const)
        // What JSON has nothing for, as `undefined`, is left as it was.
        .filter(([, value]) => value !== undefined)
      this.write(extension.id, { ...this.items(extension.id), ...Object.fromEntries(written) })
    }),
    'storage.sync.remove': method([keyList], ({ extension }, [keys]) => {
      const names = [keys].flat()
      const kept = Object.entries(this.items(extension.id)).filter(
        ([name]) => !names.includes(name),
      )
      this.write(extension.id, Object.fromEntries(kept))
    }),
    'storage.sync.clear': ({ extension }) => this.write(extension.id, {}),
  }
}

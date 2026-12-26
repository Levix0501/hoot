import type { WebContents } from 'electron'
import { z } from 'zod'
import type { ExtensionManifest } from './manifest'

/** An extension that is on, as Hoot runs it. */
export interface RunningExtension {
  id: string
  /** The folder of Hoot's copy of it. */
  folder: string
  /** Its root, `chrome-extension://<id>/`, which is also the scope of its service worker. */
  url: string
  manifest: ExtensionManifest
}

/** Who calls a method: an extension that is on, from one of its pages or its service worker. */
export interface ApiCaller {
  extension: RunningExtension
  /** The address of the page, or of the service worker's script. */
  url: string
  /** What the page runs in; `null` for the service worker. */
  page: WebContents | null
}

/** Answers a method of `chrome`, called with `args`: what it throws is why the call failed. */
export type ApiMethod = (caller: ApiCaller, args: unknown[]) => unknown

/** The methods the main process answers, by their names under `chrome`, such as `tabs.query`. */
export type ApiMethods = Readonly<Record<string, ApiMethod>>

/** A method that takes the arguments `args` says; any more are left out. */
export function method<const Items extends readonly z.ZodType[]>(
  args: Items,
  answer: (caller: ApiCaller, args: { [Index in keyof Items]: z.output<Items[Index]> }) => unknown,
): ApiMethod {
  return (caller, given) =>
    answer(
      caller,
      args.map((type, index) => {
        const parsed = type.safeParse(given[index])
        if (parsed.success) return parsed.data
        throw new Error(`Argument ${index + 1} is not valid: ${z.prettifyError(parsed.error)}`)
      }) as { [Index in keyof Items]: z.output<Items[Index]> },
    )
}

/**
 * Tells extensions of an event: each that listens to `name` is told what
 * `args` gives for it, if anything; only the extension `only`, when it is given.
 */
export type TellEvent = (
  name: string,
  args: (extension: RunningExtension) => unknown[] | null,
  only?: string,
) => void

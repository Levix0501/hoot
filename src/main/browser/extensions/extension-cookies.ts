import type { Cookie, Session } from 'electron'
import { z } from 'zod'
import { method, type ApiMethods, type TellEvent } from './extension-api'
import type { ExtensionManifest } from './manifest'
import { matchesUrl } from './match-pattern'

/** The one store of cookies there is, that of the browser tabs. */
const STORE = '0'

const named = z.object({ url: z.string(), name: z.string() })

const filter = z
  .object({
    url: z.string().nullish(),
    name: z.string().nullish(),
    domain: z.string().nullish(),
    path: z.string().nullish(),
    secure: z.boolean().nullish(),
    session: z.boolean().nullish(),
  })
  .nullish()

const newCookie = z.object({
  url: z.string(),
  name: z.string().nullish(),
  value: z.string().nullish(),
  domain: z.string().nullish(),
  path: z.string().nullish(),
  secure: z.boolean().nullish(),
  httpOnly: z.boolean().nullish(),
  sameSite: z.enum(['unspecified', 'no_restriction', 'lax', 'strict']).nullish(),
  expirationDate: z.number().nullish(),
})

/** `values` without what is `null`, which Electron does not take for nothing. */
function given<T extends object>(values: T): { [Key in keyof T]: Exclude<T[Key], null> } {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value != null)) as {
    [Key in keyof T]: Exclude<T[Key], null>
  }
}

/** Whether an extension may reach the sites a cookie goes to. */
export function mayUseCookie(
  { hosts }: Pick<ExtensionManifest, 'hosts'>,
  cookie: Pick<Cookie, 'domain' | 'path' | 'secure'>,
): boolean {
  const address = `://${(cookie.domain ?? '').replace(/^\./, '')}${cookie.path ?? '/'}`
  return (
    matchesUrl(hosts, `https${address}`) || (!cookie.secure && matchesUrl(hosts, `http${address}`))
  )
}

/** A cookie as `chrome.cookies` has it. */
function toChrome(cookie: Cookie): Record<string, unknown> {
  return { session: true, hostOnly: false, path: '/', ...cookie, storeId: STORE }
}

/** `chrome.cookies`: the cookies of the browser tabs, for the sites an extension may reach. */
export class ExtensionCookies {
  constructor(
    private readonly session: Session,
    tell: TellEvent,
    /** The ids of the tabs open. */
    private readonly tabIds: () => number[],
  ) {
    session.cookies.on('changed', (_event, cookie, cause, removed) =>
      tell('cookies.onChanged', ({ manifest }) =>
        mayUseCookie(manifest, cookie) ? [{ cookie: toChrome(cookie), cause, removed }] : null,
      ),
    )
  }

  /** The cookies an extension may use, of those that `asked` has. */
  private async cookies(
    manifest: ExtensionManifest,
    asked: z.output<typeof filter>,
  ): Promise<Cookie[]> {
    if (asked?.url != null) checkReach(manifest, asked.url)
    const cookies = await this.session.cookies.get(given(asked ?? {}))
    return cookies.filter((cookie) => mayUseCookie(manifest, cookie))
  }

  readonly methods: ApiMethods = {
    'cookies.get': method([named], async ({ extension }, [asked]) => {
      const [cookie] = await this.cookies(extension.manifest, asked)
      return cookie === undefined ? null : toChrome(cookie)
    }),
    'cookies.getAll': method([filter], async ({ extension }, [asked]) =>
      (await this.cookies(extension.manifest, asked)).map(toChrome),
    ),
    'cookies.set': method([newCookie], async ({ extension }, [cookie]) => {
      const { hostname, pathname, protocol } = checkReach(extension.manifest, cookie.url)
      const written = {
        domain: cookie.domain ?? hostname,
        path: cookie.path ?? pathname,
        secure: cookie.secure ?? protocol === 'https:',
      }
      if (!mayUseCookie(extension.manifest, written)) checkReach(extension.manifest, '')
      await this.session.cookies.set(given(cookie))
      const [now] = await this.cookies(extension.manifest, {
        url: cookie.url,
        name: cookie.name ?? '',
      })
      return now === undefined ? null : toChrome(now)
    }),
    'cookies.remove': method([named], async ({ extension }, [{ url, name }]) => {
      const cookies = await this.session.cookies.get({ url, name })
      if (!cookies.every((cookie) => mayUseCookie(extension.manifest, cookie))) {
        checkReach(extension.manifest, '')
      }
      checkReach(extension.manifest, url)
      await this.session.cookies.remove(url, name)
      return { url, name, storeId: STORE }
    }),
    'cookies.getAllCookieStores': () => [{ id: STORE, tabIds: this.tabIds() }],
  }
}

/** The address `url`, which the extension must have access to. */
function checkReach({ hosts }: ExtensionManifest, url: string): URL {
  if (!matchesUrl(hosts, url)) throw new Error(`No host permissions for cookies at url: "${url}".`)
  return new URL(url)
}

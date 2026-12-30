import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { siteOf } from '../../shared/links'
import { api } from '../lib/api'
import { iconTone, type IconTone } from '../lib/icon-tone'

/** The icon of a site, as it shows beside links to it. */
export interface ShownSiteIcon {
  /** Its picture, as a `data:` address. */
  url: string
  tone: IconTone
}

/** The icons of sites, by their names; `null` for a site without one. */
const useSiteIcons = create<Readonly<Record<string, ShownSiteIcon | null>>>()(() => ({}))

const asked = new Set<string>()

/** The side of the picture whose pixels tell the tone of an icon. */
const SAMPLE = 16

async function toneOf(url: string): Promise<IconTone> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = new OffscreenCanvas(SAMPLE, SAMPLE)
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE)
  return iconTone(context.getImageData(0, 0, SAMPLE, SAMPLE).data)
}

async function ask(site: string): Promise<void> {
  if (asked.has(site)) return
  asked.add(site)
  try {
    const icon = await api.siteIcon(site)
    if (icon.kind === 'unknown') {
      // The next link to it asks again.
      asked.delete(site)
      return
    }
    const shown = icon.kind === 'none' ? null : { url: icon.url, tone: await toneOf(icon.url) }
    useSiteIcons.setState({ [site]: shown })
  } catch (error) {
    // A picture that cannot be shown, say.
    console.error(`Could not get the icon of ${site}:`, error)
  }
}

/** The icon of the site the page at `address` is of; `null` where it has none, or until it is there. */
export function useSiteIcon(address: string): ShownSiteIcon | null {
  const site = useMemo(() => siteOf(address), [address])
  const icon = useSiteIcons((state) => (site === null ? null : state[site]))
  useEffect(() => {
    if (site !== null && icon === undefined) void ask(site)
  }, [site, icon])
  return icon ?? null
}

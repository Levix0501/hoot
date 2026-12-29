import { useEffect, useState } from 'react'

interface LocalFontFace {
  readonly family: string
}

type QueryLocalFonts = () => Promise<readonly LocalFontFace[]>

/**
 * Deduplicates, trims, filters hidden system-internal families (leading `.`),
 * and sorts font family names alphabetically.
 */
export function extractFontFamilies(faces: Iterable<LocalFontFace>): string[] {
  const unique = new Set<string>()
  for (const face of faces) {
    const family = face.family.trim()
    if (family === '' || family.startsWith('.')) continue
    unique.add(family)
  }
  return Array.from(unique).toSorted((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  )
}

let cachedFonts: readonly string[] | null = null
let pendingFonts: Promise<readonly string[]> | null = null

/**
 * Lists installed font family names via Chromium's Local Font Access API,
 * caching the result for the lifetime of the window. Returns an empty list if
 * the API is unavailable or fails.
 */
export function loadSystemFonts(): Promise<readonly string[]> {
  if (cachedFonts !== null) return Promise.resolve(cachedFonts)
  if (pendingFonts !== null) return pendingFonts
  const query = (globalThis as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts
  if (typeof query !== 'function') {
    cachedFonts = []
    return Promise.resolve(cachedFonts)
  }
  pendingFonts = query()
    .then((faces) => {
      cachedFonts = extractFontFamilies(faces)
      return cachedFonts
    })
    .catch((error: unknown) => {
      console.error('Could not list system fonts:', error)
      pendingFonts = null
      return []
    })
  return pendingFonts
}

/** Lazily reads the installed system font families once the component mounts. */
export function useSystemFonts(): readonly string[] {
  const [fonts, setFonts] = useState<readonly string[]>(() => cachedFonts ?? [])
  useEffect(() => {
    if (cachedFonts !== null) return
    let active = true
    void loadSystemFonts().then((loaded) => {
      if (active) setFonts(loaded)
    })
    return () => {
      active = false
    }
  }, [])
  return fonts
}

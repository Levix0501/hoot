import { currentLanguage } from '../../shared/i18n/messages'

const GIB = 1_024 ** 3

/**
 * Memory in bytes, in GB with a decimal, as Activity Monitor and Task Manager
 * count GB: `12.3GB`, or as the interface's language writes that. What does
 * not change does without the decimal where that is none (`isFixed`): `24GB`.
 */
export function formatGigabytes(bytes: number, isFixed = false): string {
  return new Intl.NumberFormat(currentLanguage(), {
    style: 'unit',
    unit: 'gigabyte',
    unitDisplay: 'narrow',
    minimumFractionDigits: isFixed ? 0 : 1,
    maximumFractionDigits: 1,
  }).format(bytes / GIB)
}

/** A whole percent, as the interface's language writes it: `62%`. */
export function formatPercent(percent: number): string {
  return new Intl.NumberFormat(currentLanguage(), { style: 'percent' }).format(percent / 100)
}

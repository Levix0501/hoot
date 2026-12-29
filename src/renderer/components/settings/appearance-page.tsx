import { MinusSignIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { useId, useMemo, useRef, useState } from 'react'
import { APPEARANCES, isAppearance } from '../../../shared/appearance'
import { CODE_FONT_SIZE, isDefaultFontSettings, UI_FONT_SIZE } from '../../../shared/fonts'
import { isLanguageChoice, LANGUAGE_CHOICES, LANGUAGE_NAMES } from '../../../shared/i18n/languages'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { useSystemFonts } from '../../lib/system-fonts'
import { useAppStore } from '../../store/app-store'
import { useFontStore } from '../../store/font-store'
import { useLanguageStore } from '../../store/language-store'
import { DEFAULT_CODE_FONT_LABEL, GEIST_MONO } from '../../terminal/terminal-font'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '../ui/combobox'
import { InputGroup, InputGroupAddon, InputGroupButton } from '../ui/input-group'
import { Label } from '../ui/label'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { ThemePreview } from './theme-preview'

const ROW = 'flex min-h-12 items-center justify-between gap-4 px-4 py-2.5'

/** Names of the bundled default code font to omit from the system list so it is not shown twice. */
const DEFAULT_CODE_FONT_NAMES: ReadonlySet<string> = new Set([
  DEFAULT_CODE_FONT_LABEL.toLowerCase(),
  GEIST_MONO.toLowerCase(),
])

interface FontOption {
  /** The chosen CSS font family name, or `null` for Hoot's default. */
  value: string | null
  label: string
}

/**
 * The cards of the appearances, in a row. Picking one, by clicking it or with
 * the arrow keys once it has the keyboard focus, applies it at once.
 */
function ThemeCards({ labelledBy }: { labelledBy: string }) {
  const t = useMessages()
  const appearance = useAppStore((state) => state.appearance)
  const setAppearance = useAppStore((state) => state.setAppearance)
  const picked = APPEARANCES.indexOf(appearance)
  return (
    <RadioGroup
      value={appearance}
      onValueChange={(value) => {
        if (isAppearance(value)) setAppearance(value)
      }}
      // The arrow keys stop at either end of the row instead of going round.
      onKeyDown={(event) => {
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
        const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        if ((forward && picked === APPEARANCES.length - 1) || (backward && picked === 0)) {
          event.preventDefault()
          event.preventBaseUIHandler()
        }
      }}
      aria-labelledby={labelledBy}
      className="grid-cols-3 gap-3"
      data-testid="theme-cards"
    >
      {APPEARANCES.map((value) => (
        // The choice cards of shadcn's fields: the card shows the radio's focus.
        <Label
          key={value}
          className="group/field-label cursor-pointer flex-col items-stretch gap-2.5 rounded-xl p-1.5 pb-2 ring-primary outline-ring has-data-checked:ring-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          data-testid={`theme-card-${value}`}
          data-selected={value === appearance}
        >
          <ThemePreview appearance={value} />
          <span className="flex min-w-0 items-center gap-2 px-1">
            <RadioGroupItem value={value} />
            <span className="truncate">{t.settings.appearance.themes[value]}</span>
          </span>
        </Label>
      ))}
    </RadioGroup>
  )
}

/**
 * The picker of the language Hoot shows in: the system's, or one of its own,
 * each under its own name, for whoever cannot read the one it shows in.
 */
function LanguagePicker({ labelledBy }: { labelledBy: string }) {
  const t = useMessages()
  const choice = useLanguageStore((state) => state.choice)
  const pick = useLanguageStore((state) => state.pick)
  const options = LANGUAGE_CHOICES.map((value) => ({
    value,
    label: value === 'system' ? t.settings.appearance.systemLanguage : LANGUAGE_NAMES[value],
  }))
  return (
    <Select
      items={options}
      value={choice}
      onValueChange={(value) => {
        if (isLanguageChoice(value)) pick(value)
      }}
    >
      <SelectTrigger className="min-w-40" aria-labelledby={labelledBy} data-testid="language">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {options.map(({ value, label }) => (
          <SelectItem key={value} value={value} data-testid={`language-option-${value}`}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * A searchable dropdown of Hoot's default font and every font installed on the
 * computer, keeping any previously saved family selectable even if missing.
 */
function FontPicker({
  value,
  defaultLabel,
  installedFonts,
  exclude,
  labelledBy,
  testId,
  onChange,
}: {
  value: string | null
  defaultLabel: string
  installedFonts: readonly string[]
  /** Lowercased family names to omit from `installedFonts`. */
  exclude?: ReadonlySet<string>
  labelledBy: string
  testId: string
  onChange(value: string | null): void
}) {
  const t = useMessages()
  const options = useMemo<FontOption[]>(() => {
    const items: FontOption[] = [{ value: null, label: defaultLabel }]
    const seen = new Set<string>()
    for (const family of installedFonts) {
      const key = family.toLowerCase()
      if (exclude?.has(key) || seen.has(key)) continue
      seen.add(key)
      items.push({ value: family, label: family })
    }
    if (value !== null && !seen.has(value.toLowerCase())) {
      items.splice(1, 0, { value, label: value })
    }
    return items
  }, [defaultLabel, installedFonts, exclude, value])

  const selected = useMemo(
    () => options.find((option) => option.value === value) ?? options[0],
    [options, value],
  )

  return (
    <Combobox
      items={options}
      value={selected}
      onValueChange={(option: FontOption | null) => {
        if (option !== null && option.value !== value) onChange(option.value)
      }}
      itemToStringLabel={(option: FontOption) => option.label}
      isItemEqualToValue={(item: FontOption, current: FontOption) => item.value === current.value}
      autoHighlight
    >
      <ComboboxTrigger
        aria-labelledby={labelledBy}
        data-testid={testId}
        className="flex h-8 w-56 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
      >
        <span className="truncate">{selected.label}</span>
      </ComboboxTrigger>
      <ComboboxContent align="end" className="w-64">
        <ComboboxInput
          showTrigger={false}
          placeholder={t.settings.appearance.searchFonts}
          aria-label={t.settings.appearance.searchFonts}
          data-testid={`${testId}-search`}
        />
        <ComboboxEmpty>{t.common.noMatches}</ComboboxEmpty>
        <ComboboxList>
          {(option: FontOption) => (
            <ComboboxItem
              key={option.value ?? '__default__'}
              value={option}
              data-testid={`${testId}-option-${option.value ?? 'default'}`}
            >
              <span className="truncate">{option.label}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** A numeric pixel stepper with direct keyboard entry and increment/decrement buttons. */
function FontSizeStepper({
  value,
  min,
  max,
  labelledBy,
  testId,
  onChange,
}: {
  value: number
  min: number
  max: number
  labelledBy: string
  testId: string
  onChange(value: number): void
}) {
  const t = useMessages()
  const inputRef = useRef<HTMLInputElement>(null)
  const skipBlurCommit = useRef(false)
  const [draft, setDraft] = useState(String(value))
  const [focused, setFocused] = useState(false)

  const displayed = focused ? draft : String(value)

  const clamp = (size: number) => Math.max(min, Math.min(max, Math.round(size)))

  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw.trim(), 10)
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const next = clamp(parsed)
    setDraft(String(next))
    if (next !== value) onChange(next)
  }

  const step = (delta: number) => {
    const base = focused ? Number.parseInt(draft.trim(), 10) : value
    const current = Number.isFinite(base) ? base : value
    const next = clamp(current + delta)
    setDraft(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <InputGroup className="w-32" data-testid={testId}>
      <InputGroupAddon align="inline-start">
        <InputGroupButton
          size="icon-xs"
          disabled={value <= min}
          aria-label={t.settings.appearance.decreaseFontSize}
          onClick={() => step(-1)}
          data-testid={`${testId}-decrease`}
        >
          <Icon icon={MinusSignIcon} />
        </InputGroupButton>
      </InputGroupAddon>
      <div
        className="flex min-w-0 flex-1 cursor-text items-center justify-center"
        onClick={() => inputRef.current?.focus()}
      >
        <input
          ref={inputRef}
          data-slot="input-group-control"
          type="text"
          inputMode="numeric"
          role="spinbutton"
          aria-labelledby={labelledBy}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          value={displayed}
          className="w-[2.2ch] bg-transparent text-right text-sm tabular-nums outline-none"
          onFocus={(event) => {
            skipBlurCommit.current = false
            setFocused(true)
            setDraft(String(value))
            event.currentTarget.select()
          }}
          onBlur={() => {
            setFocused(false)
            if (skipBlurCommit.current) {
              skipBlurCommit.current = false
              return
            }
            commit(draft)
          }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit(draft)
              skipBlurCommit.current = true
              setFocused(false)
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              skipBlurCommit.current = true
              setDraft(String(value))
              setFocused(false)
              event.currentTarget.blur()
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              step(1)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              step(-1)
            }
          }}
          data-testid={`${testId}-input`}
        />
        <span className="pl-0.5 text-xs text-muted-foreground select-none">px</span>
      </div>
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          disabled={value >= max}
          aria-label={t.settings.appearance.increaseFontSize}
          onClick={() => step(1)}
          data-testid={`${testId}-increase`}
        >
          <Icon icon={PlusSignIcon} />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

/** The font family and size controls for both the interface and terminals/code. */
function FontsSection({ headingId }: { headingId: string }) {
  const t = useMessages()
  const fonts = useFontStore((state) => state.settings)
  const update = useFontStore((state) => state.update)
  const reset = useFontStore((state) => state.reset)
  const installedFonts = useSystemFonts()
  const uiFontLabel = useId()
  const uiFontSizeLabel = useId()
  const codeFontLabel = useId()
  const codeFontSizeLabel = useId()

  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby={headingId}
      data-testid="fonts-section"
    >
      <div className="flex min-h-7 items-center justify-between gap-4">
        <h2 id={headingId} className="text-base font-medium">
          {t.settings.appearance.fonts}
        </h2>
        {!isDefaultFontSettings(fonts) && (
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={reset}
            data-testid="fonts-reset"
          >
            {t.settings.appearance.resetFonts}
          </Button>
        )}
      </div>
      <div className="flex flex-col divide-y rounded-xl border">
        <div className={ROW}>
          <span id={uiFontLabel} className="text-sm">
            {t.settings.appearance.uiFont}
          </span>
          <FontPicker
            value={fonts.uiFont}
            defaultLabel={t.settings.appearance.systemFont}
            installedFonts={installedFonts}
            labelledBy={uiFontLabel}
            testId="ui-font"
            onChange={(uiFont) => update({ uiFont })}
          />
        </div>
        <div className={ROW}>
          <span id={uiFontSizeLabel} className="text-sm">
            {t.settings.appearance.uiFontSize}
          </span>
          <FontSizeStepper
            value={fonts.uiFontSize}
            min={UI_FONT_SIZE.min}
            max={UI_FONT_SIZE.max}
            labelledBy={uiFontSizeLabel}
            testId="ui-font-size"
            onChange={(uiFontSize) => update({ uiFontSize })}
          />
        </div>
        <div className={ROW}>
          <span id={codeFontLabel} className="text-sm">
            {t.settings.appearance.codeFont}
          </span>
          <FontPicker
            value={fonts.codeFont}
            defaultLabel={DEFAULT_CODE_FONT_LABEL}
            installedFonts={installedFonts}
            exclude={DEFAULT_CODE_FONT_NAMES}
            labelledBy={codeFontLabel}
            testId="code-font"
            onChange={(codeFont) => update({ codeFont })}
          />
        </div>
        <div className={ROW}>
          <span id={codeFontSizeLabel} className="text-sm">
            {t.settings.appearance.codeFontSize}
          </span>
          <FontSizeStepper
            value={fonts.codeFontSize}
            min={CODE_FONT_SIZE.min}
            max={CODE_FONT_SIZE.max}
            labelledBy={codeFontSizeLabel}
            testId="code-font-size"
            onChange={(codeFontSize) => update({ codeFontSize })}
          />
        </div>
      </div>
    </section>
  )
}

/** The settings' Appearance page: theme, language, and interface/code typography. */
export function AppearancePage() {
  const t = useMessages()
  const themeHeading = useId()
  const languageHeading = useId()
  const fontsHeading = useId()
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="appearance-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.appearance}</h1>
          <section className="flex flex-col gap-4" aria-labelledby={themeHeading}>
            <div className="flex flex-col gap-1">
              <h2 id={themeHeading} className="text-base font-medium">
                {t.settings.appearance.theme}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t.settings.appearance.themeNote(api.platform === 'win32' ? 'Windows' : 'macOS')}
              </p>
            </div>
            <ThemeCards labelledBy={themeHeading} />
          </section>
          <section
            className="flex items-center justify-between gap-4"
            aria-labelledby={languageHeading}
          >
            <h2 id={languageHeading} className="text-base font-medium">
              {t.settings.appearance.language}
            </h2>
            <LanguagePicker labelledBy={languageHeading} />
          </section>
          <FontsSection headingId={fontsHeading} />
        </div>
      </div>
    </div>
  )
}

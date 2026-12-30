import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { useId, useMemo, useRef, useState, type Ref } from 'react'
import { APPEARANCES, isAppearance } from '../../../shared/appearance'
import { CODE_FONT_SIZE, UI_FONT_SIZE } from '../../../shared/fonts'
import { useMessages } from '../../lib/messages'
import { useSystemFonts } from '../../lib/system-fonts'
import { useAppStore } from '../../store/app-store'
import { useFontStore } from '../../store/font-store'
import { DEFAULT_CODE_FONT_LABEL, GEIST_MONO } from '../../terminal/terminal-font'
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
import { RadioGroup } from '../ui/radio-group'
import { Slider } from '../ui/slider'
import { SettingsCard, SettingsColumn, SettingsRow, SettingsSection } from './settings-column'
import { ThemePreview } from './theme-preview'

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
 * The appearances as small pictures of Hoot in them, in a row. Picking one, by
 * clicking it or with the arrow keys once it has the keyboard focus, applies it
 * at once.
 */
function ThemePicker({ labelledBy }: { labelledBy: string }) {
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
      className="flex gap-4"
      data-testid="theme-cards"
    >
      {APPEARANCES.map((value) => (
        <RadioPrimitive.Root
          key={value}
          value={value}
          className="group flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1.5 outline-none"
          data-testid={`theme-card-${value}`}
        >
          {/* The keyboard's focus is a ring of its own, outside the line of the one picked. */}
          <span className="w-full rounded-md group-focus-visible:outline-3 group-focus-visible:outline-offset-4">
            <ThemePreview
              appearance={value}
              className="outline-offset-2 outline-primary group-data-checked:outline-2"
            />
          </span>
          <span className="max-w-full truncate text-xs text-muted-foreground group-hover:text-foreground group-data-checked:text-foreground">
            {t.settings.appearance.themes[value]}
          </span>
        </RadioPrimitive.Root>
      ))}
    </RadioGroup>
  )
}

/**
 * A searchable dropdown of Hoot's default font and every font installed on the
 * computer, keeping any previously saved family selectable even if missing.
 */
function FontPicker({
  ref,
  value,
  defaultLabel,
  installedFonts,
  exclude,
  labelledBy,
  testId,
  onChange,
}: {
  ref: Ref<HTMLButtonElement>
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
        ref={ref}
        aria-labelledby={labelledBy}
        data-testid={testId}
        className="flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
      >
        <span className="truncate">{selected.label}</span>
      </ComboboxTrigger>
      <ComboboxContent className="min-w-(--anchor-width)">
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

/**
 * A font size on a line from small to large. It is applied as the thumb is let
 * go: the interface's own size moves the line away from under the pointer, and
 * every terminal is laid out again for a new code font size.
 */
function FontSizeSlider({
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
  /** The size at the thumb while it is dragged. */
  const [dragged, setDragged] = useState<number | null>(null)
  const size = dragged ?? value
  return (
    <div className="flex h-8 items-center gap-2.5" data-testid={testId}>
      <span className="text-xs text-muted-foreground" aria-hidden>
        A
      </span>
      <Slider
        className="flex-1"
        value={[size]}
        min={min}
        max={max}
        aria-labelledby={labelledBy}
        onValueChange={(next) => setDragged((next as number[])[0])}
        onValueCommitted={(next) => {
          setDragged(null)
          onChange((next as number[])[0])
        }}
      />
      <span className="text-base text-muted-foreground" aria-hidden>
        A
      </span>
      <span className="min-w-10 shrink-0 text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        {size} px
      </span>
    </div>
  )
}

/** A font, `null` for Hoot's default, and its size in pixels. */
interface FontChoice {
  font: string | null
  size: number
}

/** The font and size of one part of Hoot, and once they are changed a button back to the defaults. */
function FontSection({
  title,
  value,
  defaultLabel,
  exclude,
  sizes,
  testId,
  onChange,
}: {
  title: string
  value: FontChoice
  defaultLabel: string
  /** Lowercased family names to omit from the installed fonts. */
  exclude?: ReadonlySet<string>
  sizes: { default: number; min: number; max: number }
  testId: string
  onChange(value: FontChoice): void
}) {
  const t = useMessages()
  const installedFonts = useSystemFonts()
  const fontRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const resetId = useId()
  const fontId = useId()
  const sizeId = useId()
  const changed = value.font !== null || value.size !== sizes.default
  return (
    <SettingsSection
      title={title}
      titleId={titleId}
      action={
        changed && (
          <Button
            id={resetId}
            variant="ghost"
            size="xs"
            className="-mr-2 text-muted-foreground"
            aria-labelledby={`${resetId} ${titleId}`}
            onClick={() => {
              onChange({ font: null, size: sizes.default })
              // The button goes away, and the keyboard's focus on to the field after it.
              fontRef.current?.focus()
            }}
            data-testid={`${testId}-reset`}
          >
            {t.settings.appearance.resetFonts}
          </Button>
        )
      }
    >
      <SettingsCard>
        <SettingsRow label={t.settings.appearance.font} labelId={fontId}>
          <FontPicker
            ref={fontRef}
            value={value.font}
            defaultLabel={defaultLabel}
            installedFonts={installedFonts}
            exclude={exclude}
            labelledBy={`${titleId} ${fontId}`}
            testId={testId}
            onChange={(font) => onChange({ ...value, font })}
          />
        </SettingsRow>
        <SettingsRow label={t.settings.appearance.fontSize} labelId={sizeId}>
          <FontSizeSlider
            value={value.size}
            min={sizes.min}
            max={sizes.max}
            labelledBy={`${titleId} ${sizeId}`}
            testId={`${testId}-size`}
            onChange={(size) => onChange({ ...value, size })}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  )
}

/** The settings' Appearance page: the theme, and the fonts of the interface and of code. */
export function AppearancePage() {
  const t = useMessages()
  const fonts = useFontStore((state) => state.settings)
  const update = useFontStore((state) => state.update)
  const theme = useId()
  return (
    <SettingsColumn title={t.settings.nav.appearance} testId="appearance-page">
      <SettingsCard>
        <SettingsRow label={t.settings.appearance.theme} labelId={theme} fieldClassName="w-72">
          <ThemePicker labelledBy={theme} />
        </SettingsRow>
      </SettingsCard>
      <FontSection
        title={t.settings.appearance.interface}
        value={{ font: fonts.uiFont, size: fonts.uiFontSize }}
        defaultLabel={t.settings.appearance.systemFont}
        sizes={UI_FONT_SIZE}
        testId="ui-font"
        onChange={({ font, size }) => update({ uiFont: font, uiFontSize: size })}
      />
      <FontSection
        title={t.settings.appearance.code}
        value={{ font: fonts.codeFont, size: fonts.codeFontSize }}
        defaultLabel={DEFAULT_CODE_FONT_LABEL}
        exclude={DEFAULT_CODE_FONT_NAMES}
        sizes={CODE_FONT_SIZE}
        testId="code-font"
        onChange={({ font, size }) => update({ codeFont: font, codeFontSize: size })}
      />
    </SettingsColumn>
  )
}

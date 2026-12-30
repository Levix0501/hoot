import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { ListTodoIcon, SquarePenIcon } from '@hugeicons/core-free-icons'
import { useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { APPEARANCES, isAppearance } from '../../../shared/appearance'
import {
  CODE_FONT_SIZE,
  CONTENT_FONT_SIZE,
  TERMINAL_FONT_SIZE,
  terminalFontOf,
  UI_FONT_SIZE,
} from '../../../shared/fonts'
import { useMessages } from '../../lib/messages'
import { useSystemFonts } from '../../lib/system-fonts'
import { TEXT_COLORS } from '../../lib/text-colors'
import { useAppStore } from '../../store/app-store'
import { useFontStore } from '../../store/font-store'
import { codeFontFamily, DEFAULT_CODE_FONT_LABEL, GEIST_MONO } from '../../terminal/terminal-font'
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
import { RadioGroup } from '../ui/radio-group'
import { Slider } from '../ui/slider'
import { SettingsCard, SettingsColumn, SettingsRow } from './settings-column'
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
  withGeistMono = false,
  installedFonts,
  exclude,
  labelledBy,
  testId,
  onChange,
}: {
  ref: Ref<HTMLButtonElement>
  value: string | null
  defaultLabel: string
  /** Whether Geist Mono, which comes with Hoot, is there besides the default. */
  withGeistMono?: boolean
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
    if (withGeistMono) {
      items.push({ value: GEIST_MONO, label: DEFAULT_CODE_FONT_LABEL })
      seen.add(GEIST_MONO.toLowerCase())
    }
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
  }, [defaultLabel, withGeistMono, installedFonts, exclude, value])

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
 * every terminal is laid out again for a new terminal font size.
 */
function FontSizeSlider({
  value,
  min,
  max,
  labelledBy,
  testId,
  onDrag,
  onChange,
}: {
  value: number
  min: number
  max: number
  labelledBy: string
  testId: string
  /** The size at the thumb while it is dragged, and `null` as it is let go. */
  onDrag(value: number | null): void
  onChange(value: number): void
}) {
  return (
    <div className="flex h-8 items-center gap-2.5" data-testid={testId}>
      <span className="text-xs text-muted-foreground" aria-hidden>
        A
      </span>
      <Slider
        className="flex-1"
        value={[value]}
        min={min}
        max={max}
        aria-labelledby={labelledBy}
        onValueChange={(next) => onDrag((next as number[])[0])}
        onValueCommitted={(next) => {
          onDrag(null)
          onChange((next as number[])[0])
        }}
      />
      <span className="text-base text-muted-foreground" aria-hidden>
        A
      </span>
      <span className="min-w-10 shrink-0 text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        {value} px
      </span>
    </div>
  )
}

/** Rows of the sidebar, which are in the interface's font. */
function InterfaceSample() {
  const t = useMessages()
  const rows = [
    [SquarePenIcon, t.tasks.newTask],
    [ListTodoIcon, t.sidebar.tasks],
  ] as const
  return (
    <span className="flex gap-[1.25em] text-muted-foreground">
      {rows.map(([icon, name]) => (
        <span key={name} className="flex items-center gap-[0.5em]">
          <Icon icon={icon} className="size-[1.15em] shrink-0" />
          {name}
        </span>
      ))}
    </span>
  )
}

/** A line of code, in its colors. */
function CodeSample() {
  return (
    <span className="font-mono">
      <span className={TEXT_COLORS.violet}>if</span> (x !=={' '}
      <span className={TEXT_COLORS.amber}>0</span>){' '}
      <span className={TEXT_COLORS.violet}>return</span>
    </span>
  )
}

/** A shell's line in the terminal's font, with the cursor where typing goes on. */
function TerminalSample({ fontFamily }: { fontFamily: string }) {
  return (
    <span className="flex items-center" style={{ fontFamily }}>
      <span className={TEXT_COLORS.emerald}>~/hoot</span>
      <span className="whitespace-pre"> $ git pull</span>
      <span className="ml-[1ch] h-[1.25em] w-[1ch] bg-foreground" />
    </span>
  )
}

/** A font, `null` for Hoot's default, and its size in pixels. */
interface FontChoice {
  font: string | null
  size: number
}

/**
 * The font of one part of Hoot and its size, beside something that this part
 * shows in them, also in the size at the thumb while that is dragged. Once
 * they are changed there is a button back to the defaults.
 */
function FontRow({
  name,
  value,
  defaultLabel,
  withGeistMono,
  exclude,
  sizes,
  sample,
  testId,
  onChange,
}: {
  name: string
  value: FontChoice
  defaultLabel: string
  /** Whether Geist Mono, which comes with Hoot, can be picked besides the default. */
  withGeistMono?: boolean
  /** Lowercased family names to omit from the installed fonts. */
  exclude?: ReadonlySet<string>
  sizes: { default: number; min: number; max: number }
  sample: ReactNode
  testId: string
  onChange(value: FontChoice): void
}) {
  const t = useMessages()
  const installedFonts = useSystemFonts()
  const fontRef = useRef<HTMLButtonElement>(null)
  const nameId = useId()
  const resetId = useId()
  const sizeId = useId()
  const [dragged, setDragged] = useState<number | null>(null)
  const size = dragged ?? value.size
  const changed = value.font !== null || value.size !== sizes.default
  return (
    // The field is as wide as those of other rows, and below the name where both don't fit in a line.
    <div className="flex flex-wrap gap-x-4 gap-y-2.5 px-4 py-3.5">
      <div className="min-w-0 grow-999 basis-60">
        <div className="flex h-8 items-center gap-2">
          <span id={nameId} className="truncate text-sm font-medium">
            {name}
          </span>
          {changed && (
            <Button
              id={resetId}
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              aria-labelledby={`${resetId} ${nameId}`}
              onClick={() => {
                onChange({ font: null, size: sizes.default })
                // The button goes away, and the keyboard's focus on to the field after it.
                fontRef.current?.focus()
              }}
              data-testid={`${testId}-reset`}
            >
              {t.settings.appearance.resetFonts}
            </Button>
          )}
        </div>
        <div
          className="mt-1 flex h-8 items-center overflow-hidden mask-r-from-[calc(100%-2rem)] whitespace-nowrap"
          style={{ fontSize: size }}
          aria-hidden
          data-testid={`${testId}-sample`}
        >
          {sample}
        </div>
      </div>
      <div className="flex min-w-0 grow basis-64 flex-col gap-1">
        <FontPicker
          ref={fontRef}
          value={value.font}
          defaultLabel={defaultLabel}
          withGeistMono={withGeistMono}
          installedFonts={installedFonts}
          exclude={exclude}
          labelledBy={nameId}
          testId={testId}
          onChange={(font) => onChange({ ...value, font })}
        />
        <FontSizeSlider
          value={size}
          min={sizes.min}
          max={sizes.max}
          labelledBy={`${nameId} ${sizeId}`}
          testId={`${testId}-size`}
          onDrag={setDragged}
          onChange={(next) => onChange({ ...value, size: next })}
        />
        <span id={sizeId} hidden>
          {t.settings.appearance.fontSize}
        </span>
      </div>
    </div>
  )
}

/** The settings' Appearance page: the theme, and the fonts of the interface, content, code and terminals. */
export function AppearancePage() {
  const t = useMessages()
  const fonts = useFontStore((state) => state.settings)
  const update = useFontStore((state) => state.update)
  const theme = useId()
  return (
    <SettingsColumn title={t.settings.nav.appearance} testId="appearance-page">
      <div className="flex flex-col gap-6">
        <SettingsCard>
          <SettingsRow label={t.settings.appearance.theme} labelId={theme}>
            <ThemePicker labelledBy={theme} />
          </SettingsRow>
        </SettingsCard>
        <SettingsCard>
          <FontRow
            name={t.settings.appearance.uiFont}
            value={{ font: fonts.uiFont, size: fonts.uiFontSize }}
            defaultLabel={t.settings.appearance.systemFont}
            sizes={UI_FONT_SIZE}
            sample={<InterfaceSample />}
            testId="ui-font"
            onChange={({ font, size }) => update({ uiFont: font, uiFontSize: size })}
          />
          <FontRow
            name={t.settings.appearance.contentFont}
            value={{ font: fonts.contentFont, size: fonts.contentFontSize }}
            defaultLabel={t.settings.appearance.sameAsInterface}
            sizes={CONTENT_FONT_SIZE}
            sample={<span className="font-content">{t.settings.appearance.contentSample}</span>}
            testId="content-font"
            onChange={({ font, size }) => update({ contentFont: font, contentFontSize: size })}
          />
          <FontRow
            name={t.settings.appearance.codeFont}
            value={{ font: fonts.codeFont, size: fonts.codeFontSize }}
            defaultLabel={DEFAULT_CODE_FONT_LABEL}
            exclude={DEFAULT_CODE_FONT_NAMES}
            sizes={CODE_FONT_SIZE}
            sample={<CodeSample />}
            testId="code-font"
            onChange={({ font, size }) => update({ codeFont: font, codeFontSize: size })}
          />
          <FontRow
            name={t.settings.appearance.terminalFont}
            value={{ font: fonts.terminalFont, size: fonts.terminalFontSize }}
            defaultLabel={t.settings.appearance.sameAsCode}
            withGeistMono
            exclude={DEFAULT_CODE_FONT_NAMES}
            sizes={TERMINAL_FONT_SIZE}
            sample={<TerminalSample fontFamily={codeFontFamily(terminalFontOf(fonts))} />}
            testId="terminal-font"
            onChange={({ font, size }) => update({ terminalFont: font, terminalFontSize: size })}
          />
        </SettingsCard>
      </div>
    </SettingsColumn>
  )
}

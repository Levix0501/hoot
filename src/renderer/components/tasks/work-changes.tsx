import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Copy01Icon,
  EllipsisIcon,
  FileCodeIcon,
  FilePlusCornerIcon,
  Layout2ColumnIcon,
  Layout2RowIcon,
  ListChevronsDownUpIcon,
  ListTreeIcon,
  SquareSplitHorizontalIcon,
  TextWrapIcon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ChangeTypes, CodeView as DiffViewer } from '@pierre/diffs'
import { CodeView, type CodeViewHandle, type CodeViewItem } from '@pierre/diffs/react'
import type { GitStatus } from '@pierre/trees'
import { FileTree, useFileTree } from '@pierre/trees/react'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { diffLineHeight, workChangesHeaderHeight } from '../../../shared/fonts'
import { TREE_FADES_CSS } from '../../files/folder-tree'
import { api } from '../../lib/api'
import { translateDiff } from '../../lib/code-words'
import { useMessages } from '../../lib/messages'
import { sessionState, type SessionState } from '../../lib/session-state'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { hasLines, type ChangedFile } from '../../lib/worktree-changes'
import scrollbarCss from '../../scrollbars.css?inline'
import { useAppStore } from '../../store/app-store'
import {
  changesView,
  clearChangesTarget,
  FILES_WIDTH,
  NEW_VIEW,
  noteAgentAtWork,
  readyWork,
  setChangesView,
  takeChanges,
  UNREAD,
  useChanges,
  type ChangesView,
  type DiffMode,
  type ReadChanges,
  type ReadyWork,
} from '../../store/changes-store'
import { useFontStore } from '../../store/font-store'
import { agentsIn, agentsStopped } from '../../store/work-items'
import { TREE_STYLE } from '../files/file-tree-pane'
import { Icon } from '../icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { DoneButton } from './done-button'
import { MergeMenu } from './merge-menu'

/**
 * What a worktree changed (see `WorktreeChange`), and whether that is
 * merged, given the `state` of its agents (see `agentsIn`): read as this
 * starts, and again as the light of a session in it changes, as when an agent
 * stops, also while the window is in the background, and as the window comes
 * to the front, as after a file changed elsewhere. While its agents have not
 * stopped, it is read only with `always`. Nothing is read without a worktree.
 */
function useReadChanges(
  projectRoot: string,
  worktreePath: string | null,
  state: SessionState | null,
  when: 'stopped' | 'always',
): ReadChanges {
  const stopped = state !== null && agentsStopped(state)
  const lights = useAppStore(({ sessions }) =>
    sessions
      .filter((session) => session.worktreePath === worktreePath)
      .map(sessionState)
      .join(),
  )
  useEffect(() => {
    if (worktreePath !== null && !stopped) noteAgentAtWork(worktreePath)
  }, [worktreePath, stopped])

  const reads = when === 'always' || stopped
  useEffect(() => {
    if (worktreePath === null || !reads) return
    // The read begun last, whose result alone counts.
    let last = 0
    const read = async () => {
      const turn = ++last
      const result = await api.readWorktreeChanges(projectRoot, worktreePath)
      if (turn === last) takeChanges(worktreePath, result, stopped)
    }
    void read()
    const unsubscribe = useAppStore.subscribe((app, previous) => {
      if (app.windowFocused && !previous.windowFocused) void read()
    })
    return () => {
      last = -1
      unsubscribe()
    }
    // The lights are not read, but a new one, as when an agent stops, reads the files again.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [projectRoot, worktreePath, lights, reads, stopped])

  return useChanges(
    ({ byWorktree }) => (worktreePath === null ? undefined : byWorktree[worktreePath]) ?? UNREAD,
  )
}

/**
 * What a worktree has for the user to take over once its agents stopped, by
 * their `state` (see `agentsStopped`), as soon as it is read then; `null`
 * otherwise, as when it changed nothing (see `readyWork`), and without a
 * worktree.
 */
export function useReadyWork(
  projectRoot: string,
  worktreePath: string | null,
  state: SessionState | null,
): ReadyWork | null {
  return readyWork(useReadChanges(projectRoot, worktreePath, state, 'stopped'))
}

/** The files a worktree changed so far, also while its agents work; `null` before they are read, and without a worktree. */
export function useWorktreeChanges(
  projectRoot: string,
  worktreePath: string | null,
): readonly ChangedFile[] | null {
  const state = useAppStore(({ sessions }) =>
    worktreePath === null ? null : agentsIn(sessions, worktreePath).state,
  )
  return useReadChanges(projectRoot, worktreePath, state, 'always').files
}

/** The colors of lines added and removed, as Git's: the green and the red of `TEXT_COLORS`. */
export const COUNT_COLORS =
  '[--changes-added:color-mix(in_srgb,var(--color-emerald-500)_65%,contrast-color(var(--background)))] [--changes-removed:color-mix(in_srgb,var(--destructive)_75%,contrast-color(var(--background)))]'

/** The lines added and removed: +n green, -n red, either left out at none. */
export function LineCounts({
  added,
  removed,
  className,
}: {
  added: number
  removed: number
  className?: string
}) {
  return (
    <span
      className={cn('flex shrink-0 gap-1 leading-none tracking-tight tabular-nums', className)}
      data-testid="changes-counts"
      data-find-ignore=""
    >
      {added > 0 && <span className="text-(--changes-added)">+{added}</span>}
      {removed > 0 && <span className="text-(--changes-removed)">-{removed}</span>}
    </span>
  )
}

/**
 * The lines the files an issue's worktree changed add and remove in all, as
 * its Review says them after the word (see `LineCounts`), in `COUNT_COLORS`
 * that it sets; nothing without any, as for binary files.
 */
export function ReviewCounts({ files }: { files: readonly ChangedFile[] }) {
  const added = files.reduce((sum, file) => sum + file.added, 0)
  const removed = files.reduce((sum, file) => sum + file.removed, 0)
  if (added === 0 && removed === 0) return null
  return <LineCounts added={added} removed={removed} />
}

/** A file's icon, in its language's color. */
function LanguageIcon({ path }: { path: string }) {
  const color = /\.(tsx?|jsx?|mjs|cjs)$/.test(path)
    ? TEXT_COLORS.blue
    : /\.mdx?$/.test(path)
      ? TEXT_COLORS.emerald
      : 'text-muted-foreground'
  return <Icon icon={FileCodeIcon} className={cn('size-4 shrink-0', color)} />
}

/** The look of the controls over the changes: floating, round, with a faint edge. */
const CONTROL =
  'bg-background/95 shadow-[0_0_0_1px_var(--border),0_4px_16px_rgb(0_0_0/0.05)] backdrop-blur-xl dark:bg-popover'

/** Round icon buttons side by side, as one control. */
function ControlGroup({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn('flex shrink-0 items-center gap-0.5 rounded-full p-0.5', CONTROL, className)}
    >
      {children}
    </div>
  )
}

/** An icon button of a control group, named by its tooltip; tinted while `pressed`. */
function IconControl({
  label,
  pressed,
  onClick,
  children,
  testId,
}: {
  label: string
  pressed?: boolean
  onClick(): void
  children: ReactNode
  testId: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
            className={cn(
              'flex h-7 cursor-pointer items-center justify-center rounded-full px-1 text-muted-foreground outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring/50 [&_svg]:size-4',
              pressed && [
                'bg-blue-500/10 ring-1 ring-blue-500/20 ring-inset hover:bg-blue-500/15',
                TEXT_COLORS.blue,
              ],
            )}
            data-testid={testId}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/** The look of what goes on from the changes: round, in the primary color. */
const NEXT =
  'flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-primary px-3 text-[0.8125rem]/5 font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 has-[svg]:pe-2 data-popup-open:bg-primary/90'

/**
 * What goes on from the changes: Merge, with the agent that worked in the
 * worktree, or opening the agents to merge with (see `MergeMenu`); and once
 * they are merged, Done (see `DoneButton`).
 */
function NextButton({
  projectRoot,
  worktreePath,
  merged,
}: {
  projectRoot: string
  worktreePath: string
  merged: boolean
}) {
  if (merged) {
    return (
      <DoneButton
        projectRoot={projectRoot}
        worktreePath={worktreePath}
        trigger={<button type="button" className={NEXT} data-testid="changes-done" />}
      />
    )
  }
  return (
    <MergeMenu
      projectRoot={projectRoot}
      worktreePath={worktreePath}
      align="end"
      testId="changes-merge-agent"
      trigger={<button type="button" className={NEXT} data-testid="changes-merge" />}
      chevron={<Icon icon={ArrowDown01Icon} className="size-4" />}
    />
  )
}

/**
 * Inside the diffs' shadow root: the code in the chosen code font and size, on
 * the panel's own background; lines added and removed tinted from Git's green
 * and red, the runs of unchanged lines between them on a faint blue, and line
 * numbers at 65% of the text; and the window's scrollbars.
 */
const DIFF_CSS = `
${scrollbarCss}
:host,
pre {
  --diffs-font-family: var(--code-font-family);
  --diffs-font-size: var(--code-font-size);
  --diffs-line-height: var(--diff-line-height);
  --diffs-light-bg: var(--background) !important;
  --diffs-dark-bg: var(--background) !important;
  --diffs-addition-color-override: var(--changes-added);
  --diffs-deletion-color-override: var(--changes-removed);
  --diffs-bg-separator-override: color-mix(in lab, var(--background) 94%, var(--color-blue-500));
  --diffs-fg-number-override: color-mix(in oklab, var(--foreground) 65%, var(--background));
}
[data-indicators=bars] [data-line-type=change-deletion][data-column-number]::before {
  background: var(--diffs-deletion-base) !important;
}
`

const NEXT_MODE: Record<DiffMode, DiffMode> = { unified: 'split', split: 'auto', auto: 'unified' }
const MODE_ICONS: Record<DiffMode, IconSvgElement> = {
  unified: Layout2RowIcon,
  split: Layout2ColumnIcon,
  auto: SquareSplitHorizontalIcon,
}
/** The least width of the diffs at which Auto puts old beside new. */
const SPLIT_WIDTH = 800

/** Whether the list of changed files shows; it does until the user hides it. */
const FILES_OPEN_KEY = 'hoot-changes-files-open'
function storedFilesOpen(): boolean {
  try {
    return localStorage.getItem(FILES_OPEN_KEY) !== '0'
  } catch {
    return true
  }
}

/**
 * How narrow the changed files' pane gets as it is dragged, in CSS pixels,
 * and how narrow a drag hides it. It takes 60% of the changes at most, also
 * as they get narrower.
 */
const FILES_LEAST = 200
const FILES_CLOSE = 100

/** No files, while there are none to show. */
const NO_FILES: readonly ChangedFile[] = []

/**
 * The page of what a worktree changed, which its Review opens, on the Tasks
 * page or in the sidebar, in a tab of the worktree's row: a line with the
 * lines added and removed, the diffs' own controls, Merge, or once they are
 * merged, Done, and what shows or hides the changed files; under it the
 * diffs, file after file, each under a head that folds it, and beside them
 * the changed files as a tree, where a click scrolls the diffs to a file.
 * Deleted files, and files without lines to show, start folded. In a page
 * narrower than 560px, the diffs have the tree's room. It shows as it was left
 * when its tab shows again (see `ChangesView`).
 */
export function ChangesPage({
  projectRoot,
  worktreePath,
}: {
  projectRoot: string
  worktreePath: string
}) {
  const t = useMessages()
  const agents = useAppStore(({ sessions }) => agentsIn(sessions, worktreePath).state)
  const changes = useReadChanges(projectRoot, worktreePath, agents, 'always')
  const { files, failure } = changes
  const merged = readyWork(changes) === 'merged'
  const list = files ?? NO_FILES
  const view = useChanges((state) => state.views[worktreePath]) ?? NEW_VIEW
  const { wrap, mode, folds, filesWidth } = view
  const setView = (change: Partial<ChangesView>) => setChangesView(worktreePath, change)
  // Till the user folds or unfolds one, the deleted files are folded. Those
  // without lines always are.
  const collapsed = useMemo(() => {
    const folded = new Set(
      folds ?? list.filter((file) => file.type === 'deleted').map((file) => file.path),
    )
    for (const file of list) if (!hasLines(file)) folded.add(file.path)
    return folded
  }, [folds, list])
  const foldable = useMemo(() => list.filter(hasLines), [list])
  const [filesOpen, setFilesOpen] = useState(storedFilesOpen)
  const diffs = useRef<CodeViewHandle<undefined, undefined>>(null)
  const total = useMemo(
    () => ({
      added: list.reduce((sum, file) => sum + file.added, 0),
      removed: list.reduce((sum, file) => sum + file.removed, 0),
    }),
    [list],
  )
  const anyOpen = foldable.some((file) => !collapsed.has(file.path))

  const showFiles = (open: boolean) => {
    setFilesOpen(open)
    try {
      localStorage.setItem(FILES_OPEN_KEY, open ? '1' : '0')
    } catch {
      // Only a convenience.
    }
  }

  /** Unfolds a file and scrolls the diffs to it. */
  const goTo = (path: string) => {
    if (collapsed.has(path) && foldable.some((file) => file.path === path)) {
      const next = new Set(collapsed)
      next.delete(path)
      setView({ folds: next })
    }
    requestAnimationFrame(() => diffs.current?.scrollTo({ type: 'item', id: path, align: 'start' }))
  }

  const target = useChanges((state) => state.targets[worktreePath])
  useEffect(() => {
    if (target === undefined || files === null) return
    clearChangesTarget(worktreePath, target.seq)
    const matched = list.find((file) => file.path === target.path || file.oldPath === target.path)
    if (matched === undefined) return
    const nextFolds =
      collapsed.has(matched.path) && foldable.some((file) => file.path === matched.path)
        ? new Set([...collapsed].filter((path) => path !== matched.path))
        : undefined
    setChangesView(worktreePath, {
      ...(nextFolds !== undefined && { folds: nextFolds }),
      place: { type: 'item', id: matched.path, offset: 0 },
    })
    requestAnimationFrame(() =>
      diffs.current?.scrollTo({ type: 'item', id: matched.path, align: 'start' }),
    )
  }, [target, files, list, collapsed, foldable, worktreePath])

  if (list.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="changes">
        {files !== null ? (
          <ChangesEmpty>
            {merged && <NextButton projectRoot={projectRoot} worktreePath={worktreePath} merged />}
          </ChangesEmpty>
        ) : (
          failure !== null && (
            <p
              className="flex min-h-0 flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground"
              data-testid="changes-failure"
            >
              {failure}
            </p>
          )
        )}
      </div>
    )
  }
  return (
    <div
      className={cn('@container/changes flex min-h-0 flex-1 flex-col', COUNT_COLORS)}
      data-testid="changes"
    >
      <div
        className="flex h-12 shrink-0 items-center gap-1.5 border-b px-2"
        data-testid="changes-header"
      >
        {/* In a pane too narrow for all of the line, the buttons have it. */}
        <LineCounts
          added={total.added}
          removed={total.removed}
          className="ps-2 text-[0.8125rem] @max-[360px]/changes:hidden"
        />
        <span className="flex-1" />
        <ControlGroup>
          <IconControl
            label={t.tasks.changes.wrap}
            pressed={wrap}
            onClick={() => setView({ wrap: !wrap })}
            testId="changes-wrap"
          >
            <Icon icon={TextWrapIcon} />
          </IconControl>
          <IconControl
            label={anyOpen ? t.tasks.changes.collapseAll : t.tasks.changes.expandAll}
            onClick={() =>
              setView({ folds: new Set(anyOpen ? foldable.map((file) => file.path) : []) })
            }
            testId="changes-fold-all"
          >
            <Icon icon={anyOpen ? ListChevronsDownUpIcon : UnfoldMoreIcon} />
          </IconControl>
          <IconControl
            label={t.tasks.changes.switchTo[NEXT_MODE[mode]]}
            onClick={() => setView({ mode: NEXT_MODE[mode] })}
            testId="changes-mode"
          >
            <Icon icon={MODE_ICONS[mode]} />
          </IconControl>
        </ControlGroup>
        <NextButton projectRoot={projectRoot} worktreePath={worktreePath} merged={merged} />
        <ControlGroup className="@max-[560px]/changes:hidden">
          <IconControl
            label={filesOpen ? t.tasks.changes.hideFiles : t.tasks.changes.showFiles}
            pressed={filesOpen}
            onClick={() => showFiles(!filesOpen)}
            testId="changes-files-toggle"
          >
            <Icon icon={ListTreeIcon} />
          </IconControl>
        </ControlGroup>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <DiffList
          projectRoot={projectRoot}
          worktreePath={worktreePath}
          files={list}
          collapsed={collapsed}
          onCollapse={(next) => setView({ folds: next })}
          wrap={wrap}
          mode={mode}
          diffs={diffs}
        />
        {filesOpen && (
          <ChangedFilesTree
            files={list}
            width={filesWidth}
            onWidth={(width) => setView({ filesWidth: width })}
            onClose={() => {
              showFiles(false)
              setView({ filesWidth: FILES_WIDTH })
            }}
            onPick={goTo}
          />
        )}
      </div>
    </div>
  )
}

/** A worktree without changes, as before its agent makes any, or once they are merged, with what goes on from there. */
function ChangesEmpty({ children }: { children: ReactNode }) {
  const t = useMessages()
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-3 py-6 text-center"
      data-testid="changes-empty"
    >
      <Icon icon={FilePlusCornerIcon} className="size-16 text-muted-foreground" strokeWidth={1.1} />
      <p className="text-lg/6 font-medium">{t.tasks.changes.none}</p>
      {children}
    </div>
  )
}

/**
 * What scrolls the diffs back to where they are: the first line in view, as
 * far from the top as it is now, or a file, where none of its lines are;
 * `null` at their start. It holds while the files before it change.
 */
function placeOf(viewer: DiffViewer<undefined, undefined>): ChangesView['place'] {
  const top = viewer.getScrollTop()
  if (top <= 0) return null
  for (const { id, instance } of viewer.getRenderedItems()) {
    const start = viewer.getTopForItem(id)
    if (start === undefined || start + instance.getVirtualizedHeight() <= top) continue
    // The head of a file whose start is out of view covers the lines at the top.
    const covered =
      start < top ? workChangesHeaderHeight(useFontStore.getState().settings.uiFontSize) : 0
    const line = start < top ? instance.getNumericScrollAnchor(top - start + covered) : undefined
    if (line === undefined) return { type: 'item', id, offset: start - top }
    const { lineNumber, side } = line
    return { type: 'line', id, lineNumber, side, offset: start + line.top - top - covered }
  }
  return null
}

interface DiffsProps {
  projectRoot: string
  worktreePath: string
  files: readonly ChangedFile[]
  collapsed: ReadonlySet<string>
  onCollapse(next: ReadonlySet<string>): void
  wrap: boolean
  diffs: RefObject<CodeViewHandle<undefined, undefined> | null>
}

/** The diffs, drawn once it is known whether there is room for old beside new, or they would be drawn twice. */
function DiffList({ mode, ...props }: DiffsProps & { mode: DiffMode }) {
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState<boolean | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null) return
    const measure = () => setWide(element.clientWidth >= SPLIT_WIDTH)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1">
      {wide !== null && <Diffs {...props} split={mode === 'split' || (mode === 'auto' && wide)} />}
    </div>
  )
}

/**
 * The diffs, file after file, each under its head, scrolling on their own,
 * and back to where they were when their tab shows again.
 */
function Diffs({
  projectRoot,
  worktreePath,
  files,
  collapsed,
  onCollapse,
  wrap,
  split,
  diffs,
}: DiffsProps & { split: boolean }) {
  useLayoutEffect(() => {
    const viewer = diffs.current?.getInstance()
    if (viewer === undefined) return
    const { place } = changesView(worktreePath)
    if (place !== null && viewer.getItem(place.id) !== undefined) {
      // The start of the file, should the line no longer be in it.
      viewer.scrollTo({ type: 'item', id: place.id })
      viewer.scrollTo(place)
    }
    // Taken down before they get there, as React does once in development,
    // they keep the place they were on the way to.
    let scrolled = false
    const unsubscribe = viewer.subscribeToScroll(() => {
      scrolled = true
    })
    return () => {
      unsubscribe()
      if (scrolled) setChangesView(worktreePath, { place: placeOf(viewer) })
    }
  }, [diffs, worktreePath])
  const items = useMemo<CodeViewItem<undefined>[]>(
    () =>
      files.map((file) => ({
        id: file.path,
        type: 'diff',
        fileDiff: file.diff,
        collapsed: collapsed.has(file.path),
        // A file is drawn again only under another version.
        version: 2 * file.version + (collapsed.has(file.path) ? 1 : 0),
      })),
    [files, collapsed],
  )
  const codeFontSize = useFontStore((state) => state.settings.codeFontSize)
  const uiFontSize = useFontStore((state) => state.settings.uiFontSize)
  const lineHeight = diffLineHeight(codeFontSize)
  const fileHeaderHeight = workChangesHeaderHeight(uiFontSize)
  const options = useMemo(
    () =>
      ({
        theme: { dark: 'pierre-dark', light: 'pierre-light' },
        themeType: 'system',
        diffStyle: split ? 'split' : 'unified',
        diffIndicators: 'bars',
        lineDiffType: 'word-alt',
        hunkSeparators: 'line-info',
        expansionLineCount: 20,
        overflow: wrap ? 'wrap' : 'scroll',
        stickyHeaders: true,
        layout: { paddingTop: 0, paddingBottom: 12, gap: 0 },
        itemMetrics: { lineHeight, diffHeaderHeight: fileHeaderHeight },
        unsafeCSS: DIFF_CSS,
        onPostRender: translateDiff,
      }) as const,
    [split, wrap, lineHeight, fileHeaderHeight],
  )
  const byPath = useMemo(() => new Map(files.map((file) => [file.path, file])), [files])

  /** Folds or unfolds a file with lines; with ⌥, every such file the same way. */
  const toggle = (file: ChangedFile, all: boolean) => {
    if (!hasLines(file)) return
    const fold = !collapsed.has(file.path)
    if (all) {
      onCollapse(fold ? new Set(files.filter(hasLines).map((entry) => entry.path)) : new Set())
      return
    }
    const next = new Set(collapsed)
    if (fold) next.add(file.path)
    else next.delete(file.path)
    onCollapse(next)
  }

  return (
    <CodeView
      ref={diffs}
      items={items}
      options={options}
      disableWorkerPool
      className="min-h-0 min-w-0 flex-1 overflow-auto fade-y-4 before:hidden after:-mt-4"
      renderCustomHeader={(entry) => {
        const file = byPath.get(entry.id)
        return file === undefined ? null : (
          <FileHeader
            projectRoot={projectRoot}
            worktreePath={worktreePath}
            file={file}
            height={fileHeaderHeight}
            collapsed={collapsed.has(file.path)}
            onToggle={(all) => toggle(file, all)}
          />
        )
      }}
    />
  )
}

/**
 * The head of a file's diff, which folds and unfolds it: its icon, its path
 * with the folder lighter, after the path it had for a file renamed, cut
 * from the start when long, a chevron on hover, its lines added and
 * removed, or why they are left out, and its menu. A file without lines to
 * show has no chevron and does not unfold.
 */
function FileHeader({
  projectRoot,
  worktreePath,
  file,
  height,
  collapsed,
  onToggle,
}: {
  projectRoot: string
  worktreePath: string
  file: ChangedFile
  height: number
  collapsed: boolean
  onToggle(all: boolean): void
}) {
  const t = useMessages()
  const lines = hasLines(file)
  return (
    <div
      className={cn(
        'group/file relative flex w-full items-center gap-2 border-b bg-background ps-3 pe-2 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:mt-px after:h-2 after:bg-linear-to-b after:from-background font-sans text-[0.8125rem]/5 text-foreground shadow-[0_-1px_0_var(--border)] select-none',
        lines ? 'cursor-pointer' : 'cursor-default',
        COUNT_COLORS,
      )}
      style={{ height }}
      onClick={(event) => onToggle(event.altKey)}
      data-testid="changes-file-header"
      data-path={file.path}
      data-collapsed={collapsed}
    >
      <LanguageIcon path={file.path} />
      <span className="flex min-w-0 items-center gap-1 ps-1">
        <span className="min-w-0 truncate text-left [direction:rtl]" data-user-text="">
          <bdi>
            {file.oldPath !== null && (
              <span className="text-muted-foreground" data-testid="changes-old-path">
                {file.oldPath} →{' '}
              </span>
            )}
            {file.folder !== '' && <span className="text-muted-foreground">{file.folder}/</span>}
            {file.name}
          </bdi>
        </span>
        {lines && (
          <Icon
            icon={ArrowRight01Icon}
            className={cn(
              'size-4 shrink-0 text-muted-foreground opacity-0 group-hover/file:opacity-100',
              !collapsed && 'rotate-90',
            )}
          />
        )}
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-1">
        {file.omitted === null ? (
          <LineCounts added={file.added} removed={file.removed} className="mx-1" />
        ) : (
          <span className="mx-1 text-muted-foreground" data-testid="changes-omitted">
            {t.tasks.changes[file.omitted]}
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={t.tasks.changes.fileActions}
                onClick={(event) => event.stopPropagation()}
                className="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring/50 data-popup-open:bg-accent"
                data-testid="changes-file-menu"
              />
            }
          >
            <Icon icon={EllipsisIcon} className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-36">
            <DropdownMenuItem
              onClick={() => api.copyFilePath({ projectRoot, worktreePath }, file.path)}
            >
              <Icon icon={Copy01Icon} />
              {t.common.copyPath}
            </DropdownMenuItem>
            {lines && (
              <DropdownMenuItem onClick={() => onToggle(false)}>
                <Icon icon={collapsed ? UnfoldMoreIcon : ListChevronsDownUpIcon} />
                {collapsed ? t.tasks.changes.expandFile : t.tasks.changes.collapseFile}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  )
}

/** How each kind of change shows in the tree. */
const GIT_STATUS: Record<ChangeTypes, GitStatus> = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
}

/**
 * The tree's colors and type, as the file panel's tree has them, a fainter
 * shade on the selected row, with added files in Git's green, removed ones
 * in its red, and changed ones in the text's own color.
 */
const CHANGES_TREE_STYLE = {
  ...TREE_STYLE,
  '--trees-selected-bg-override': 'color-mix(in oklab, var(--foreground) 5%, transparent)',
  '--trees-padding-inline-override': '4px',
  '--trees-status-added-override': 'var(--changes-added)',
  '--trees-status-untracked-override': 'var(--changes-added)',
  '--trees-status-deleted-override': 'var(--changes-removed)',
  '--trees-status-modified-override': 'var(--foreground)',
  '--trees-status-renamed-override': 'var(--foreground)',
} as CSSProperties

/**
 * Inside the tree's shadow root: no letter for a file's kind of change, which
 * its name's color tells, and its lines added and removed at 12 px in
 * figures of one width; and the window's scrollbars.
 */
const TREE_CSS = `
${scrollbarCss}
${TREE_FADES_CSS}
[data-item-section="git"] {
  display: none;
}
[data-item-section="decoration"] {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
`

/**
 * The changed files as a tree beside the diffs, every folder open, each file
 * with its lines added and removed at its end; a click on one scrolls the
 * diffs to it. Its left edge drags it wider or narrower (see `FILES_LEAST`),
 * and a double click there gives it its first width back. It is made again as
 * the files change.
 */
function ChangedFilesTree({
  files,
  width,
  onWidth,
  onClose,
  onPick,
}: {
  files: readonly ChangedFile[]
  width: number
  onWidth(width: number): void
  onClose(): void
  onPick(path: string): void
}) {
  const pane = useRef<HTMLDivElement>(null)
  const made = useMemo(
    () =>
      files
        .map(
          (file) => `${file.path}\0${file.type}\0${file.added}\0${file.removed}\0${file.omitted}`,
        )
        .join('\n'),
    [files],
  )

  /** Drags the pane's left edge: wider to the left, narrower to the right, gone under `FILES_CLOSE`. */
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    const room = pane.current?.parentElement?.clientWidth ?? 0
    const startX = event.clientX
    const startWidth = pane.current?.offsetWidth ?? width
    let wanted = startWidth
    handle.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) => {
      wanted = startWidth + startX - moved.clientX
      onWidth(Math.min(room * 0.6, Math.max(FILES_LEAST, wanted)))
    }
    const end = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      if (wanted < FILES_CLOSE) onClose()
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }

  return (
    <div
      ref={pane}
      className="relative flex h-full max-w-3/5 shrink-0 border-l @max-[560px]/changes:hidden"
      style={{ width }}
      data-testid="changes-tree"
    >
      <div
        className="group/edge absolute inset-y-0 -left-0.5 z-10 w-2.5 cursor-col-resize"
        onPointerDown={drag}
        onDoubleClick={() => onWidth(FILES_WIDTH)}
        role="separator"
        aria-orientation="vertical"
      >
        <span className="absolute inset-y-0 left-0.5 w-px bg-linear-to-b from-transparent via-foreground/25 to-transparent opacity-0 group-hover/edge:opacity-100 group-active/edge:opacity-100" />
      </div>
      <FilesTree key={made} files={files} onPick={onPick} />
    </div>
  )
}

/** The tree itself, made once from the files. */
function FilesTree({
  files,
  onPick,
}: {
  files: readonly ChangedFile[]
  onPick(path: string): void
}) {
  const byPath = useMemo(() => new Map(files.map((file) => [file.path, file])), [files])
  const picked = useRef(onPick)
  useEffect(() => {
    picked.current = onPick
  })
  const { model } = useFileTree({
    paths: files.map((file) => file.path),
    initialExpansion: 'open',
    flattenEmptyDirectories: true,
    itemHeight: 28,
    stickyFolders: true,
    search: false,
    gitStatus: files.map((file) => ({ path: file.path, status: GIT_STATUS[file.type] })),
    renderRowDecoration: ({ item }) => {
      const file = item.kind === 'file' ? byPath.get(item.path) : undefined
      if (file === undefined || file.omitted !== null) return null
      const parts = [
        ...(file.added > 0 ? [{ text: `+${file.added}`, color: 'var(--changes-added)' }] : []),
        ...(file.added > 0 && file.removed > 0 ? [{ text: '\u00a0' }] : []),
        ...(file.removed > 0
          ? [{ text: `-${file.removed}`, color: 'var(--changes-removed)' }]
          : []),
      ]
      return { text: parts.map((part) => part.text).join(''), parts }
    },
    unsafeCSS: TREE_CSS,
    onSelectionChange: (paths) => {
      const path = paths[0]
      if (path !== undefined && byPath.has(path)) picked.current(path)
    },
  })
  return <FileTree model={model} className="block size-full pt-1 pl-1" style={CHANGES_TREE_STYLE} />
}

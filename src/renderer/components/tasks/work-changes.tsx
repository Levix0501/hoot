import type { ChangeTypes } from '@pierre/diffs'
import { CodeView, type CodeViewHandle, type CodeViewItem } from '@pierre/diffs/react'
import type { GitStatus } from '@pierre/trees'
import { FileTree, useFileTree } from '@pierre/trees/react'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Columns2Icon,
  CopyIcon,
  EllipsisIcon,
  FileCodeIcon,
  FilePlus2Icon,
  ListChevronsDownUpIcon,
  ListChevronsUpDownIcon,
  ListTreeIcon,
  Rows2Icon,
  SquareSplitHorizontalIcon,
  WrapTextIcon,
} from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { api } from '../../lib/api'
import { translateDiff } from '../../lib/code-words'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { hasLines, type ChangedFile } from '../../lib/worktree-changes'
import { useAppStore } from '../../store/app-store'
import {
  filesToReview,
  noteAgentAtWork,
  takeChanges,
  UNREAD,
  useChanges,
  type ReadChanges,
} from '../../store/changes-store'
import { readyToReview, type WorkItem } from '../../store/work-items'
import { TERMINAL_FONT_FAMILY } from '../../terminal/terminal-font'
import { TREE_STYLE } from '../files/file-tree-pane'
import { StatusIcon } from '../issues/issue-icons'
import { StateLight } from '../state-light'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { MergeMenu } from './merge-menu'

/**
 * What an issue's worktree changed (see `WorktreeChange`), read as this
 * starts, and again as the issue's light changes, as when its agent stops,
 * also while the window is in the background, and as the window comes to the
 * front, as after a file changed elsewhere. Nothing is read without an issue.
 */
export function useItemChanges(item: WorkItem | null): ReadChanges {
  const projectRoot = item?.projectRoot ?? null
  const worktreePath = item?.worktree?.path ?? null
  const light = item?.state ?? null
  const atRest = item !== null && readyToReview(item)

  useEffect(() => {
    if (projectRoot === null || worktreePath === null) return
    // The read begun last, whose result alone counts.
    let last = 0
    const read = async () => {
      const turn = ++last
      const result = await api.readWorktreeChanges(projectRoot, worktreePath)
      if (turn === last) takeChanges(worktreePath, result, atRest)
    }
    void read()
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (state.windowFocused && !previous.windowFocused) void read()
    })
    return () => {
      last = -1
      unsubscribe()
    }
    // The light is not read, but a new one, as when the agent stops, reads the files again.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [projectRoot, worktreePath, light, atRest])

  return useChanges(
    (state) => (worktreePath === null ? undefined : state.byWorktree[worktreePath]) ?? UNREAD,
  )
}

/**
 * The files an issue's row offers to merge and review once its agent stopped
 * (see `readyToReview`), as soon as they are read then; `null` otherwise, as
 * when its worktree changed nothing (see `filesToReview`).
 */
export function useFilesToReview(item: WorkItem | null): readonly ChangedFile[] | null {
  const worktreePath = item?.worktree?.path ?? null
  const ready = item !== null && readyToReview(item)
  useEffect(() => {
    if (worktreePath !== null && !ready) noteAgentAtWork(worktreePath)
  }, [worktreePath, ready])
  return filesToReview(useItemChanges(ready ? item : null))
}

/** The colors of lines added and removed, as Git's. */
export const COUNT_COLORS =
  '[--changes-added:#00a240] [--changes-removed:#ba2623] dark:[--changes-added:#40c977] dark:[--changes-removed:#fa423e]'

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
    ? 'text-[#1a85d4] dark:text-[#69b1ff]'
    : /\.mdx?$/.test(path)
      ? 'text-[#199f43] dark:text-[#5ecc71]'
      : 'text-[#84848a] dark:text-[#adadb1]'
  return <FileCodeIcon className={cn('size-4 shrink-0', color)} />
}

/** The look of the controls over the changes: floating, round, with a faint edge. */
const CONTROL =
  'bg-background/95 shadow-[0_0_0_1px_var(--border),0_4px_16px_rgb(0_0_0/0.05)] backdrop-blur-xl dark:bg-popover'

/** Round icon buttons side by side, as one control. */
function ControlGroup({ children }: { children: ReactNode }) {
  return (
    <div className={cn('flex shrink-0 items-center gap-0.5 rounded-full p-0.5', CONTROL)}>
      {children}
    </div>
  )
}

/** An icon button of a control group, named by its tooltip; shaded in the accent color while `pressed`. */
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
              'flex h-7 cursor-default items-center justify-center rounded-full px-1 text-muted-foreground outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring/50 [&_svg]:size-4',
              pressed &&
                'bg-[color-mix(in_oklab,var(--background)_90%,var(--ring))] text-ring ring-1 ring-ring/20 ring-inset hover:bg-[color-mix(in_oklab,var(--background)_85%,var(--ring))]',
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

/**
 * Merge over the changes: round, in the primary color, merging with the agent
 * that worked in the worktree, or opening the agents to merge with (see
 * `MergeMenu`).
 */
function MergeButton({ item }: { item: WorkItem }) {
  return (
    <MergeMenu
      item={item}
      align="end"
      testId="changes-merge-agent"
      trigger={
        <button
          type="button"
          className="flex h-8 shrink-0 cursor-default items-center gap-1 rounded-full bg-primary px-3 text-[13px]/5 font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 has-[svg]:pe-2 data-popup-open:bg-primary/90"
          data-testid="changes-merge"
        />
      }
      chevron={<ChevronDownIcon className="size-4" />}
    />
  )
}

/**
 * The heights the diffs lay out by, before anything is drawn: a line of code,
 * 1.8 times its 12 px, and a file's head. The list reserves these for every
 * file, drawn or not, and never measures them, so they must be what is drawn.
 */
const LINE_HEIGHT = 21.6
const FILE_HEADER_HEIGHT = 37

/**
 * Inside the diffs' shadow root: the code in the terminal's font at 12 px,
 * its lines 1.8 times as high, on the panel's own background; lines added
 * and removed tinted from Git's green and red, the runs of unchanged lines
 * between them on a faint blue, and line numbers at 65% of the text.
 */
const DIFF_CSS = `
:host,
pre {
  --diffs-font-family: ${TERMINAL_FONT_FAMILY};
  --diffs-font-size: 12px;
  --diffs-line-height: ${LINE_HEIGHT}px;
  --diffs-light-bg: var(--background) !important;
  --diffs-dark-bg: var(--background) !important;
  --diffs-addition-color-override: var(--changes-added);
  --diffs-deletion-color-override: var(--changes-removed);
  --diffs-bg-separator-override: color-mix(in lab, var(--background) 94%, var(--ring));
  --diffs-fg-number-override: color-mix(in oklab, var(--foreground) 65%, var(--background));
}
[data-indicators=bars] [data-line-type=change-deletion][data-column-number]::before {
  background: var(--diffs-deletion-base) !important;
}
`

/** How a file's lines show: one column, old beside new, or old beside new on a wide enough view. */
type DiffMode = 'unified' | 'split' | 'auto'
const NEXT_MODE: Record<DiffMode, DiffMode> = { unified: 'split', split: 'auto', auto: 'unified' }
const MODE_ICONS: Record<DiffMode, typeof Rows2Icon> = {
  unified: Rows2Icon,
  split: Columns2Icon,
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

/** The changed files' pane: 250 px at first, 200 px to 60% of the changes as dragged, hidden when dragged under 100 px. */
const TREE_WIDTH = 250
const TREE_LEAST = 200
const TREE_CLOSE = 100

/** No files, while there are none to show. */
const NO_FILES: readonly ChangedFile[] = []

/** What leads the title of the issue whose changes show: its agent's light, once done a tick, else its status. */
function Lead({ item }: { item: WorkItem }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
      {item.stage === 'done' ? (
        <CheckIcon className="size-3.5 text-muted-foreground/70" />
      ) : item.state !== null ? (
        <StateLight state={item.state} />
      ) : (
        <StatusIcon status={item.issue.status} className="size-3.5" />
      )}
    </span>
  )
}

/** The title of the issue whose changes show, after its agent's light. */
export function ChangesTitle({ item }: { item: WorkItem }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5 ps-1.5" data-testid="changes-title">
      <Lead item={item} />
      <span className="truncate text-sm/5" data-user-text="">
        {item.issue.title}
      </span>
    </span>
  )
}

/**
 * What an issue's worktree changed: a row with `lead` (as the issue's
 * title), the lines added and removed, the diffs' own controls, Merge, what
 * shows or hides the changed files, and `end`; under it the diffs, file
 * after file, each under a head that folds it, and beside them the changed
 * files as a tree, where a click scrolls the diffs to a file. Deleted files,
 * and files without lines to show, start folded.
 */
export function ChangesView({
  item,
  changes,
  lead,
  end,
}: {
  item: WorkItem
  changes: ReadChanges
  lead?: ReactNode
  end?: ReactNode
}) {
  const t = useMessages()
  const { files, failure } = changes
  const list = files ?? NO_FILES
  const [wrap, setWrap] = useState(false)
  const [mode, setMode] = useState<DiffMode>('auto')
  // The files folded, once the user folded or unfolded one; till then the
  // deleted ones. Those without lines always are.
  const [folds, setFolds] = useState<ReadonlySet<string> | null>(null)
  const collapsed = useMemo(() => {
    const folded = new Set(
      folds ?? list.filter((file) => file.type === 'deleted').map((file) => file.path),
    )
    for (const file of list) if (!hasLines(file)) folded.add(file.path)
    return folded
  }, [folds, list])
  const foldable = useMemo(() => list.filter(hasLines), [list])
  const [filesOpen, setFilesOpen] = useState(storedFilesOpen)
  const [treeWidth, setTreeWidth] = useState(TREE_WIDTH)
  const view = useRef<CodeViewHandle<undefined, undefined>>(null)
  const total = useMemo(
    () => ({
      added: list.reduce((sum, file) => sum + file.added, 0),
      removed: list.reduce((sum, file) => sum + file.removed, 0),
    }),
    [list],
  )
  const anyOpen = foldable.some((file) => !collapsed.has(file.path))
  const ModeIcon = MODE_ICONS[mode]
  const some = list.length > 0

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
      setFolds(next)
    }
    requestAnimationFrame(() => view.current?.scrollTo({ type: 'item', id: path, align: 'start' }))
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', COUNT_COLORS)} data-testid="changes">
      <div
        className="flex h-12 shrink-0 items-center gap-1.5 border-b px-2"
        data-testid="changes-header"
      >
        {lead}
        {some && (
          <LineCounts added={total.added} removed={total.removed} className="ps-2 text-[13px]" />
        )}
        <span className="flex-1" />
        {some && (
          <>
            <ControlGroup>
              <IconControl
                label={t.tasks.changes.wrap}
                pressed={wrap}
                onClick={() => setWrap(!wrap)}
                testId="changes-wrap"
              >
                <WrapTextIcon />
              </IconControl>
              <IconControl
                label={anyOpen ? t.tasks.changes.collapseAll : t.tasks.changes.expandAll}
                onClick={() =>
                  setFolds(anyOpen ? new Set(foldable.map((file) => file.path)) : new Set())
                }
                testId="changes-fold-all"
              >
                {anyOpen ? <ListChevronsDownUpIcon /> : <ListChevronsUpDownIcon />}
              </IconControl>
              <IconControl
                label={t.tasks.changes.switchTo[NEXT_MODE[mode]]}
                onClick={() => setMode(NEXT_MODE[mode])}
                testId="changes-mode"
              >
                <ModeIcon />
              </IconControl>
            </ControlGroup>
            <MergeButton item={item} />
            <ControlGroup>
              <IconControl
                label={filesOpen ? t.tasks.changes.hideFiles : t.tasks.changes.showFiles}
                pressed={filesOpen}
                onClick={() => showFiles(!filesOpen)}
                testId="changes-files-toggle"
              >
                <ListTreeIcon />
              </IconControl>
            </ControlGroup>
          </>
        )}
        {end}
      </div>
      {files === null ? (
        failure === null ? (
          <div className="flex-1" />
        ) : (
          <p
            className="flex min-h-0 flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground"
            data-testid="changes-failure"
          >
            {failure}
          </p>
        )
      ) : !some ? (
        <ChangesEmpty />
      ) : (
        <div className="relative flex min-h-0 flex-1">
          <DiffList
            item={item}
            files={list}
            collapsed={collapsed}
            onCollapse={setFolds}
            wrap={wrap}
            mode={mode}
            view={view}
          />
          {filesOpen && (
            <ChangedFilesTree
              files={list}
              width={treeWidth}
              onWidth={setTreeWidth}
              onClose={() => {
                showFiles(false)
                setTreeWidth(TREE_WIDTH)
              }}
              onPick={goTo}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** A worktree without changes yet. */
function ChangesEmpty() {
  const t = useMessages()
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-3 py-6 text-center"
      data-testid="changes-empty"
    >
      <FilePlus2Icon className="size-16 text-muted-foreground" strokeWidth={1.1} />
      <p className="text-lg/6 font-medium">{t.tasks.changes.none}</p>
    </div>
  )
}

/** The diffs, file after file, each under its head, scrolling on their own. */
function DiffList({
  item,
  files,
  collapsed,
  onCollapse,
  wrap,
  mode,
  view,
}: {
  item: WorkItem
  files: readonly ChangedFile[]
  collapsed: ReadonlySet<string>
  onCollapse(next: ReadonlySet<string>): void
  wrap: boolean
  mode: DiffMode
  view: RefObject<CodeViewHandle<undefined, undefined> | null>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = box.current
    if (element === null) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const split = mode === 'split' || (mode === 'auto' && width >= SPLIT_WIDTH)
  const items = useMemo<CodeViewItem<undefined>[]>(
    () =>
      files.map((file) => ({
        id: file.path,
        type: 'diff',
        fileDiff: file.diff,
        collapsed: collapsed.has(file.path),
        version: collapsed.has(file.path) ? 1 : 0,
      })),
    [files, collapsed],
  )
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
        itemMetrics: { lineHeight: LINE_HEIGHT, diffHeaderHeight: FILE_HEADER_HEIGHT },
        unsafeCSS: DIFF_CSS,
        onPostRender: translateDiff,
      }) as const,
    [split, wrap],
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
    <div ref={box} className="flex min-h-0 min-w-0 flex-1">
      <CodeView
        ref={view}
        items={items}
        options={options}
        disableWorkerPool
        className="min-h-0 min-w-0 flex-1 overflow-auto"
        renderCustomHeader={(entry) => {
          const file = byPath.get(entry.id)
          return file === undefined ? null : (
            <FileHeader
              item={item}
              file={file}
              collapsed={collapsed.has(file.path)}
              onToggle={(all) => toggle(file, all)}
            />
          )
        }}
      />
    </div>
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
  item,
  file,
  collapsed,
  onToggle,
}: {
  item: WorkItem
  file: ChangedFile
  collapsed: boolean
  onToggle(all: boolean): void
}) {
  const t = useMessages()
  const lines = hasLines(file)
  return (
    <div
      className={cn(
        'group/file flex w-full cursor-default items-center gap-2 border-b bg-background ps-3 pe-2 font-sans text-[13px]/5 text-foreground shadow-[0_-1px_0_var(--border)] select-none',
        COUNT_COLORS,
      )}
      style={{ height: FILE_HEADER_HEIGHT }}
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
          <ChevronRightIcon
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
                className="flex size-5 cursor-default items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring/50 data-popup-open:bg-accent"
                data-testid="changes-file-menu"
              />
            }
          >
            <EllipsisIcon className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-36">
            <DropdownMenuItem
              onClick={() =>
                api.copyFilePath(
                  { projectRoot: item.projectRoot, worktreePath: item.worktree?.path ?? null },
                  file.path,
                )
              }
            >
              <CopyIcon />
              {t.common.copyPath}
            </DropdownMenuItem>
            {lines && (
              <DropdownMenuItem onClick={() => onToggle(false)}>
                {collapsed ? <ListChevronsUpDownIcon /> : <ListChevronsDownUpIcon />}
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
 * figures of one width.
 */
const TREE_CSS = `
[data-item-section="git"] {
  display: none;
}
[data-item-section="decoration"] {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
`

/**
 * The changed files as a tree beside the diffs, every folder open, each file
 * with its lines added and removed at its end; a click on one scrolls the
 * diffs to it. Its left edge drags it wider or narrower (see `TREE_WIDTH`).
 * It is made again as the files change.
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

  /** Drags the pane's left edge: wider to the left, narrower to the right, gone under `TREE_CLOSE`. */
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    const room = pane.current?.parentElement?.clientWidth ?? 0
    const most = Math.max(TREE_LEAST, room * 0.6)
    const startX = event.clientX
    const startWidth = width
    let wanted = startWidth
    handle.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) => {
      wanted = startWidth + startX - moved.clientX
      onWidth(Math.min(most, Math.max(TREE_LEAST, wanted)))
    }
    const end = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      if (wanted < TREE_CLOSE) onClose()
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }

  return (
    <div
      ref={pane}
      className="relative flex h-full shrink-0 border-l"
      style={{ width }}
      data-testid="changes-tree"
    >
      <div
        className="group/edge absolute inset-y-0 -left-2 z-10 w-4 cursor-col-resize"
        onPointerDown={drag}
        onDoubleClick={() => onWidth(TREE_WIDTH)}
        role="separator"
        aria-orientation="vertical"
      >
        <span className="absolute inset-y-0 left-1/2 w-px bg-linear-to-b from-transparent via-foreground/25 to-transparent opacity-0 group-hover/edge:opacity-100 group-active/edge:opacity-100" />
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
  return <FileTree model={model} className="block size-full px-1 pt-1" style={CHANGES_TREE_STYLE} />
}

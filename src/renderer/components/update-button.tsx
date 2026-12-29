import { ArrowDown02Icon, Refresh01Icon } from '@hugeicons/core-free-icons'
import { updateButtonState } from '../../shared/updates'
import { useMessages } from '../lib/messages'
import { TEXT_COLORS } from '../lib/text-colors'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { Icon } from './icon'
import { Spinner } from './ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/** The update button's circle: a faint blue behind an icon of the same blue. */
const UPDATE_CIRCLE = `bg-blue-500/14 dark:bg-blue-500/24 ${TEXT_COLORS.blue}`

/**
 * The radius of the ring along the update button's circle, which is 28
 * wide, in a line 2 wide; and the ring's length.
 */
const DOWNLOAD_RING_RADIUS = 13
const DOWNLOAD_RING_LENGTH = 2 * Math.PI * DOWNLOAD_RING_RADIUS

/**
 * How much of the update has downloaded: an arc along the edge of the
 * update button's circle, clockwise from the top, which grows smoothly from
 * one percentage to the next; a dot to begin with, so that the download
 * shows as started.
 */
function DownloadRing({ percent }: { percent: number }) {
  const share = Math.max(2, Math.min(100, percent)) / 100
  return (
    <svg viewBox="0 0 28 28" className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle
        cx="14"
        cy="14"
        r={DOWNLOAD_RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={DOWNLOAD_RING_LENGTH}
        strokeDashoffset={DOWNLOAD_RING_LENGTH * (1 - share)}
        className="transition-[stroke-dashoffset] duration-300 ease-linear motion-reduce:transition-none"
      />
    </svg>
  )
}

/**
 * Once Hoot can restart into a newer version of itself, its button right of
 * Settings: a restart arrow in a blue circle, which restarts it. While a
 * newer version is out that did not download by itself, a down arrow, which
 * downloads it first. A click begins with a look for the newest version, as
 * another can have come out meanwhile. A spinner shows that look, and Hoot
 * restarting; while a version downloads, an arc along the circle's edge shows
 * how much has arrived. None of the three can be clicked. The button's
 * tooltip names what a click does, or what Hoot is doing.
 */
export function UpdateButton() {
  const t = useMessages()
  const updates = useAppStore((state) => state.updates)
  const installUpdate = useAppStore((state) => state.installUpdate)
  if (updates === null || updates.state.kind === 'none') return null
  const button = updateButtonState(updates)
  if (button === null) return null
  const { version } = updates.state
  const percent = updates.state.kind === 'downloading' ? updates.state.percent : 0
  const busy = button !== 'update' && button !== 'restart'
  const [label, description] = {
    update: [t.updates.update, t.updates.updateToHoot(version)],
    restart: [t.updates.restartToUpdate, t.updates.restartInto(version)],
    checking: [t.settings.about.checking, t.settings.about.checking],
    downloading: [t.updates.downloading(percent), t.updates.downloadingHoot(version, percent)],
    restarting: [t.updates.restarting, t.updates.restartingInto(version)],
  }[button]
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(
              'relative grid size-7 shrink-0 place-items-center rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              UPDATE_CIRCLE,
              busy
                ? 'cursor-default'
                : 'cursor-pointer hover:bg-blue-500/22 dark:hover:bg-blue-500/34',
            )}
            onClick={() => {
              if (!busy) installUpdate()
            }}
            aria-disabled={busy || undefined}
            data-testid="update-button"
            data-state={button}
          />
        }
      >
        {button === 'downloading' && <DownloadRing percent={percent} />}
        {button === 'checking' || button === 'restarting' ? (
          <Spinner className="size-3.5" />
        ) : button === 'restart' ? (
          <Icon icon={Refresh01Icon} className="size-3.5" strokeWidth={2.25} />
        ) : (
          // Smaller inside the ring.
          <Icon
            icon={ArrowDown02Icon}
            className={button === 'downloading' ? 'size-3' : 'size-3.5'}
            strokeWidth={2.25}
          />
        )}
        <span className="sr-only">{description}</span>
      </TooltipTrigger>
      <TooltipContent data-testid="update-tooltip">
        <span className="tabular-nums">{label}</span>
      </TooltipContent>
    </Tooltip>
  )
}

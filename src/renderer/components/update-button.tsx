import { ArrowDownIcon, RotateCwIcon } from 'lucide-react'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { Spinner } from './ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/**
 * The update button's circle: Hoot's blue, faint behind an icon of the same
 * blue, which is darker on the light sidebar and lighter on the dark one.
 */
const UPDATE_CIRCLE =
  'bg-chart-1/14 text-[oklch(0.56_0.19_259)] dark:bg-chart-1/24 dark:text-[oklch(0.76_0.13_259)]'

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
 * While a newer version of Hoot is out, its button right of Settings: an
 * arrow in a blue circle, which downloads the version and then restarts Hoot
 * into it. While the version downloads, an arc along the circle's edge shows
 * how much has arrived; should Hoot not restart once it has (the user kept it
 * running while agents were being installed or updated), the arrow turns
 * into a restart one, which restarts it; while Hoot restarts, a spinner.
 * Neither downloading nor restarting can be clicked. Its tooltip names what a
 * click does, or how far the download is.
 */
export function UpdateButton() {
  const t = useMessages()
  const update = useAppStore((state) => state.update)
  const installUpdate = useAppStore((state) => state.installUpdate)
  if (update.kind === 'none') return null
  const busy = update.kind === 'downloading' || update.kind === 'restarting'
  const [label, description] =
    update.kind === 'available'
      ? [t.updates.update, t.updates.updateToHoot(update.version)]
      : update.kind === 'downloading'
        ? [
            t.updates.downloading(update.percent),
            t.updates.downloadingHoot(update.version, update.percent),
          ]
        : update.kind === 'downloaded'
          ? [t.updates.restartToUpdate, t.updates.restartInto(update.version)]
          : [t.updates.restarting, t.updates.restartingInto(update.version)]
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(
              'relative grid size-7 shrink-0 cursor-default place-items-center rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              UPDATE_CIRCLE,
              !busy && 'hover:bg-chart-1/22 dark:hover:bg-chart-1/34',
            )}
            onClick={() => {
              if (!busy) installUpdate()
            }}
            aria-disabled={busy || undefined}
            data-testid="update-button"
            data-state={update.kind}
          />
        }
      >
        {update.kind === 'downloading' && <DownloadRing percent={update.percent} />}
        {update.kind === 'restarting' ? (
          <Spinner className="size-3.5" />
        ) : update.kind === 'downloaded' ? (
          <RotateCwIcon className="size-3.5" strokeWidth={2.25} />
        ) : (
          // Smaller inside the ring.
          <ArrowDownIcon
            className={update.kind === 'downloading' ? 'size-3' : 'size-3.5'}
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

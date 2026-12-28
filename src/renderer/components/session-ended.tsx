import { Cancel01Icon, PlayIcon } from '@hugeicons/core-free-icons'
import { describeExit, isNormalExit } from '../../shared/session'
import { useMessages } from '../lib/messages'
import { useAppStore, type UiSession } from '../store/app-store'
import { Icon } from './icon'
import { Button } from './ui/button'

/**
 * Under the terminal of a session whose program ended, why it ended, with a
 * button that resumes a saved session whose agent ended any other way than
 * normally, or else closes the session; a session that runs shows nothing
 * here. Resuming a saved session shows the session that continues it, unless
 * `inPlace`, where it continues in the terminal shown above, as with its
 * issue on the Tasks page.
 */
export function SessionEnded({
  session,
  inPlace = false,
}: {
  session: UiSession
  inPlace?: boolean
}) {
  const t = useMessages()
  const closeSession = useAppStore((state) => state.closeSession)
  const resumeSavedSession = useAppStore((state) => state.resumeSavedSession)
  const saved = useAppStore((state) =>
    session.savedSessionId === null
      ? undefined
      : state.savedSessions.find((candidate) => candidate.id === session.savedSessionId),
  )
  const { exit } = session
  if (session.status !== 'exited' || exit === null) return null
  // A saved session whose agent ended any other way than normally keeps its
  // last output, and can be resumed; another session, and one closed by the
  // user, close instead.
  const resumable = saved !== undefined && !isNormalExit(exit)
  return (
    <div
      className="flex shrink-0 items-center gap-3 border-t bg-muted/50 px-4 py-2 text-sm"
      role="status"
      data-testid="session-ended"
      data-abnormal={exit.abnormal}
    >
      <span
        className={exit.abnormal ? 'min-w-0 flex-1 text-destructive' : 'min-w-0 flex-1'}
        data-testid="session-exit-message"
      >
        {describeExit(exit)}
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (resumable) resumeSavedSession(saved.id, { show: !inPlace })
          else void closeSession(session.id)
        }}
        data-testid={resumable ? 'session-ended-resume' : 'session-ended-close'}
      >
        <Icon icon={resumable ? PlayIcon : Cancel01Icon} />
        {resumable ? t.sessions.resume : t.common.close}
      </Button>
    </div>
  )
}

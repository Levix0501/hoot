import { app, dialog, type BrowserWindow } from 'electron'
import type { AgentOperationSummary } from '../shared/agents'
import { messages } from '../shared/i18n/messages'
import { IpcChannel } from '../shared/ipc'
import {
  describeQuit,
  quitConfirmationLabel,
  quitQuestion,
  type QuitReason,
} from '../shared/session'

export interface QuitGuardOptions {
  getWindow(): BrowserWindow | null
  /** Makes the window visible to the user so they can answer. */
  presentWindow(window: BrowserWindow): void
  /**
   * How many sessions are starting or running, other than those being
   * closed, whose processes end anyway.
   */
  runningSessionCount(): number
  /** Ends every running session and stops the background host. */
  endSessions(): Promise<void>
  /** The agents being installed or updated, and those waiting to be. */
  agentOperations(): AgentOperationSummary[]
  /**
   * Stops them: those waiting never run, and the command of the one running
   * is sent SIGTERM; settles once its process has ended, and none is left
   * running or waiting. Those asked for afterwards never run either, until
   * `resumeAgentOperations`.
   */
  stopAgentOperations(): Promise<void>
  /** Lets agents be installed and updated again, once Hoot keeps running after stopping them. */
  resumeAgentOperations(): void
  /** Called when the user chose to keep Hoot running. */
  onCancel(): void
  /**
   * Whether the user was told, once, that quitting leaves the running
   * sessions running in the background (see `QuitReason`); none is told
   * without it.
   */
  backgroundNoticeShown?(): boolean
  /** Notes that the user was told, as they quit after reading it. */
  markBackgroundNoticeShown?(): void
}

/**
 * Guards quitting and restarting into an update.
 *
 * Normal quit and update restarts leave running sessions alive in the
 * background terminal host, so they only ask for confirmation when agents are
 * currently being installed or updated (in-process tasks that quitting would
 * interrupt), and the first time Hoot quits while sessions run, to tell the
 * user that they keep running. `quitAndEndSessions()` explicitly asks when
 * sessions or agent operations are running, then ends every session and quits.
 */
export class QuitGuard {
  private allowQuit = false
  private awaitingAnswer = false
  /**
   * Set while a confirmed quit or restart waits for the agents' operations to
   * stop, which can take as long as npm needs to finish the step under way.
   */
  private stopping = false
  /**
   * Set while Hoot restarts into an update, whose quit asks nothing: the user
   * asked for it, and Hoot opens again with its sessions.
   */
  private restarting = false
  /** Installs the update that the open question asks to restart into. */
  private install: (() => void) | null = null
  /** Whether the pending quit explicitly ends background sessions before exiting. */
  private endingSessions = false
  /** Whether the open question tells that the sessions keep running in the background. */
  private tellingBackground = false

  constructor(private readonly options: QuitGuardOptions) {}

  /** Lets the app quit without asking, for example on SIGTERM. */
  allow(): void {
    this.allowQuit = true
  }

  /** Call from the window `close` and app `before-quit` events. */
  intercept(event: Electron.Event): void {
    if (this.allowQuit || this.restarting) return
    // Hoot quits or restarts once the command it stopped has ended. Quitting
    // before would leave that command running without Hoot, which would not
    // wait for it.
    if (this.stopping) {
      event.preventDefault()
      return
    }
    const tell = !this.awaitingAnswer && this.needsBackgroundNotice()
    if (!this.needsAnswer(false) && !tell) return
    event.preventDefault()
    if (tell) {
      this.install = null
      this.endingSessions = false
      this.tellingBackground = true
      this.ask('background', true)
      return
    }
    this.ask('quit', false)
  }

  /**
   * Explicitly ends all background sessions and quits Hoot. Asks for
   * confirmation when sessions are running or agent operations are under way.
   */
  quitAndEndSessions(): void {
    if (this.allowQuit || this.stopping) return
    if (!this.needsAnswer(true)) {
      this.allowQuit = true
      void this.options.endSessions().finally(() => app.quit())
      return
    }
    if (!this.awaitingAnswer) {
      this.install = null
      this.endingSessions = true
      this.tellingBackground = false
    }
    this.ask('quit', true)
  }

  /**
   * Restarts Hoot into a downloaded update by calling `install`, which quits
   * Hoot: at once while no agent is being installed or updated (running
   * sessions continue in the background host), otherwise once the user
   * confirms and those operations stop.
   */
  restartToUpdate(install: () => void): void {
    if (this.stopping) return
    if (!this.needsAnswer(false)) {
      this.restarting = true
      install()
      return
    }
    if (!this.awaitingAnswer) {
      this.install = install
      this.endingSessions = false
      this.tellingBackground = false
    }
    this.ask('update', false)
  }

  async answer(confirmed: boolean): Promise<void> {
    this.awaitingAnswer = false
    const install = this.install
    const endingSessions = this.endingSessions
    const toldBackground = this.tellingBackground
    this.install = null
    this.endingSessions = false
    this.tellingBackground = false
    if (this.allowQuit || this.stopping) return
    if (!confirmed) {
      this.options.onCancel()
      return
    }
    if (toldBackground) this.options.markBackgroundNoticeShown?.()
    this.stopping = true
    try {
      await this.options.stopAgentOperations()
    } finally {
      this.stopping = false
    }
    if (install) {
      this.restarting = true
      install()
      return
    }
    this.allowQuit = true
    if (endingSessions) await this.options.endSessions()
    app.quit()
  }

  /**
   * Call when downloading or installing an update failed. Should Hoot have
   * stopped the agents' operations to restart into it, it keeps running, and
   * they can run again; not while it quits, or waits to.
   */
  updateFailed(): void {
    this.restarting = false
    if (this.allowQuit || this.stopping) return
    this.options.resumeAgentOperations()
  }

  /** Whether quitting now leaves sessions running that the user was never told of. */
  private needsBackgroundNotice(): boolean {
    const shown = this.options.backgroundNoticeShown
    return shown !== undefined && !shown() && this.options.runningSessionCount() > 0
  }

  private needsAnswer(includeSessions: boolean): boolean {
    if (this.options.agentOperations().length > 0) return true
    return includeSessions && this.options.runningSessionCount() > 0
  }

  private ask(reason: QuitReason, includeSessions: boolean): void {
    if (this.awaitingAnswer) {
      const window = this.options.getWindow()
      if (window) this.options.presentWindow(window)
      return
    }
    this.awaitingAnswer = true
    const running = includeSessions ? this.options.runningSessionCount() : 0
    const operations = this.options.agentOperations()
    const window = this.options.getWindow()
    if (!window || window.isDestroyed() || window.webContents.isCrashed()) {
      // Without a working window, ask with a native dialog.
      void dialog
        .showMessageBox({
          type: reason === 'background' ? 'info' : 'warning',
          message: quitQuestion(reason),
          detail: describeQuit(running, reason, operations),
          buttons: [quitConfirmationLabel(running, reason), messages().common.cancel],
          defaultId: 0,
          cancelId: 1,
        })
        .then(({ response }) => this.answer(response === 0))
      return
    }
    this.options.presentWindow(window)
    window.webContents.send(IpcChannel.confirmQuit, running, reason, operations)
  }
}

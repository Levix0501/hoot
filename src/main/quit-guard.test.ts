import type { BrowserWindow } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentOperationSummary } from '../shared/agents'
import { IpcChannel } from '../shared/ipc'

const electron = vi.hoisted(() => ({
  app: { quit: vi.fn<() => void>() },
  dialog: {
    showMessageBox:
      vi.fn<(options: Electron.MessageBoxOptions) => Promise<Electron.MessageBoxReturnValue>>(),
  },
}))
vi.mock('electron', () => electron)

const { QuitGuard } = await import('./quit-guard')

function fakeWindow() {
  const send = vi.fn<(channel: string, ...args: unknown[]) => void>()
  const window = {
    isDestroyed: () => false,
    webContents: { isCrashed: () => false, send },
  } as unknown as BrowserWindow
  return { window, send }
}

function setup(options: {
  running: number
  window: BrowserWindow | null
  operations?: AgentOperationSummary[]
  /** Settles when stopping the operations is done; at once without it. */
  stopped?: Promise<void>
  /**
   * Whether the user was told that sessions keep running in the background;
   * without it, the guard has no such notice.
   */
  noticeShown?: boolean
}) {
  let running = options.running
  let operations = options.operations ?? []
  const calls: string[] = []
  const presentWindow = vi.fn<(window: BrowserWindow) => void>()
  const onCancel = vi.fn<() => void>()
  const endSessions = vi.fn<() => Promise<void>>(async () => {
    calls.push('end sessions')
    running = 0
  })
  const stopAgentOperations = vi.fn<() => Promise<void>>(async () => {
    calls.push('stop operations')
    await options.stopped
    operations = []
  })
  const resumeAgentOperations = vi.fn<() => void>(() => calls.push('resume operations'))
  let noticeShown = options.noticeShown
  const notice =
    noticeShown === undefined
      ? {}
      : {
          backgroundNoticeShown: () => noticeShown === true,
          markBackgroundNoticeShown: () => {
            calls.push('notice shown')
            noticeShown = true
          },
        }
  const guard = new QuitGuard({
    getWindow: () => options.window,
    presentWindow,
    runningSessionCount: () => running,
    endSessions,
    agentOperations: () => operations,
    stopAgentOperations,
    resumeAgentOperations,
    onCancel,
    ...notice,
  })
  const setRunning = (count: number) => {
    running = count
  }
  return {
    guard,
    presentWindow,
    onCancel,
    endSessions,
    stopAgentOperations,
    resumeAgentOperations,
    setRunning,
    calls,
  }
}

const updating: AgentOperationSummary = { label: 'Claude Code', kind: 'update', waiting: false }
const waiting: AgentOperationSummary = { label: 'Codex', kind: 'update', waiting: true }

const quitEvent = () => {
  const preventDefault = vi.fn<() => void>()
  return { event: { preventDefault } as unknown as Electron.Event, preventDefault }
}

beforeEach(() => {
  electron.app.quit.mockReset()
  electron.dialog.showMessageBox.mockReset()
})

describe('QuitGuard', () => {
  it('lets the window close and the app quit without asking even while sessions run in the background', () => {
    const { window, send } = fakeWindow()
    const { guard, endSessions } = setup({ running: 2, window })
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(endSessions).not.toHaveBeenCalled()
  })

  it('restarts into an update at once even while sessions run in the background', () => {
    const { window, send } = fakeWindow()
    const { guard, endSessions } = setup({ running: 2, window })
    const install = vi.fn<() => void>()
    guard.restartToUpdate(install)
    expect(install).toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(endSessions).not.toHaveBeenCalled()
  })

  it('quits without asking once allowed', () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({ running: 1, window, operations: [updating] })
    guard.allow()
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('QuitGuard with agents being installed or updated', () => {
  it('asks when agents are being installed or updated, without counting background sessions', () => {
    const { window, send } = fakeWindow()
    const { guard, presentWindow } = setup({
      running: 2,
      window,
      operations: [updating, waiting],
    })
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).toHaveBeenCalled()
    expect(presentWindow).toHaveBeenCalledWith(window)
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 0, 'quit', [updating, waiting])

    // Asking again while the question is open only brings the window back.
    guard.intercept(quitEvent().event)
    expect(send).toHaveBeenCalledTimes(1)
    expect(presentWindow).toHaveBeenCalledTimes(2)
  })

  it('keeps the operations when the user cancels', async () => {
    const { window } = fakeWindow()
    const { guard, stopAgentOperations, onCancel } = setup({
      running: 0,
      window,
      operations: [updating],
    })
    guard.intercept(quitEvent().event)
    await guard.answer(false)
    expect(onCancel).toHaveBeenCalled()
    expect(stopAgentOperations).not.toHaveBeenCalled()
    expect(electron.app.quit).not.toHaveBeenCalled()
  })

  it('stops the operations and quits without ending background sessions when confirmed', async () => {
    const { window } = fakeWindow()
    const { guard, calls } = setup({ running: 1, window, operations: [updating] })
    guard.intercept(quitEvent().event)
    await guard.answer(true)
    expect(calls).toEqual(['stop operations'])
    expect(electron.app.quit).toHaveBeenCalled()
  })

  it('asks before restarting into an update, stops the operations, and leaves sessions running', async () => {
    const { window, send } = fakeWindow()
    const { guard, calls } = setup({ running: 2, window, operations: [updating] })
    const install = vi.fn<() => void>(() => calls.push('install'))
    guard.restartToUpdate(install)
    expect(install).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 0, 'update', [updating])
    await guard.answer(true)
    expect(calls).toEqual(['stop operations', 'install'])
  })

  it('holds every other quit and close while it waits for operations to stop, then quits once', async () => {
    const { window, send } = fakeWindow()
    const stopped = Promise.withResolvers<void>()
    const { guard, calls } = setup({
      running: 0,
      window,
      operations: [updating],
      stopped: stopped.promise,
    })
    guard.intercept(quitEvent().event)
    const answered = guard.answer(true)
    expect(calls).toEqual(['stop operations'])
    for (let attempt = 0; attempt < 2; attempt++) {
      const { event, preventDefault } = quitEvent()
      guard.intercept(event)
      expect(preventDefault).toHaveBeenCalled()
    }
    expect(send).toHaveBeenCalledTimes(1)
    expect(electron.app.quit).not.toHaveBeenCalled()

    stopped.resolve()
    await answered
    expect(calls).toEqual(['stop operations'])
    expect(electron.app.quit).toHaveBeenCalledTimes(1)
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('holds quitting and restarting again while a confirmed restart waits for operations to stop', async () => {
    const { window, send } = fakeWindow()
    const stopped = Promise.withResolvers<void>()
    const { guard, calls } = setup({
      running: 0,
      window,
      operations: [updating],
      stopped: stopped.promise,
    })
    const install = vi.fn<() => void>(() => calls.push('install'))
    guard.restartToUpdate(install)
    const answered = guard.answer(true)
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).toHaveBeenCalled()
    const again = vi.fn<() => void>()
    guard.restartToUpdate(again)
    expect(send).toHaveBeenCalledTimes(1)

    stopped.resolve()
    await answered
    expect(calls).toEqual(['stop operations', 'install'])
    expect(again).not.toHaveBeenCalled()
    expect(electron.app.quit).not.toHaveBeenCalled()
  })

  it('still quits without asking on SIGTERM while it waits for operations to stop', () => {
    const { window } = fakeWindow()
    const { guard } = setup({
      running: 0,
      window,
      operations: [updating],
      stopped: new Promise<void>(() => {}),
    })
    guard.intercept(quitEvent().event)
    void guard.answer(true)
    guard.allow()
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('lets operations run again when restarting into the update fails', async () => {
    const { window } = fakeWindow()
    const { guard, calls } = setup({ running: 0, window, operations: [updating] })
    const install = vi.fn<() => void>(() => calls.push('install'))
    guard.restartToUpdate(install)
    await guard.answer(true)
    guard.updateFailed()
    expect(calls).toEqual(['stop operations', 'install', 'resume operations'])
  })

  it('keeps operations stopped while quitting when an update fails then', async () => {
    const { window } = fakeWindow()
    const stopped = Promise.withResolvers<void>()
    const { guard, resumeAgentOperations } = setup({
      running: 0,
      window,
      operations: [updating],
      stopped: stopped.promise,
    })
    guard.intercept(quitEvent().event)
    const answered = guard.answer(true)
    guard.updateFailed()
    stopped.resolve()
    await answered
    guard.updateFailed()
    expect(resumeAgentOperations).not.toHaveBeenCalled()
    expect(electron.app.quit).toHaveBeenCalledTimes(1)
  })

  it('names operations in the native dialog when there is no window', async () => {
    electron.dialog.showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false })
    const { guard, stopAgentOperations } = setup({
      running: 1,
      window: null,
      operations: [updating],
    })
    guard.intercept(quitEvent().event)
    expect(electron.dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Quit Hoot?',
        detail: 'Claude Code is being updated. Quitting will stop it.',
        buttons: ['Stop and Quit', 'Cancel'],
      }),
    )
    await vi.waitFor(() => expect(electron.app.quit).toHaveBeenCalled())
    expect(stopAgentOperations).toHaveBeenCalled()
  })

  it('lets an open question about quitting stand when restartToUpdate is called', async () => {
    const { window, send } = fakeWindow()
    const { guard, presentWindow } = setup({ running: 0, window, operations: [updating] })
    guard.intercept(quitEvent().event)
    const install = vi.fn<() => void>()
    guard.restartToUpdate(install)
    expect(send).toHaveBeenCalledTimes(1)
    expect(presentWindow).toHaveBeenCalledTimes(2)

    await guard.answer(true)
    expect(install).not.toHaveBeenCalled()
    expect(electron.app.quit).toHaveBeenCalled()
  })
})

describe('QuitGuard.quitAndEndSessions', () => {
  it('ends sessions and quits at once when nothing is running', async () => {
    const { window, send } = fakeWindow()
    const { guard, endSessions } = setup({ running: 0, window })
    guard.quitAndEndSessions()
    await vi.waitFor(() => expect(electron.app.quit).toHaveBeenCalled())
    expect(endSessions).toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('asks in the window with the running session count, then ends sessions and quits when confirmed', async () => {
    const { window, send } = fakeWindow()
    const { guard, presentWindow, calls } = setup({
      running: 2,
      window,
      operations: [updating],
    })
    guard.quitAndEndSessions()
    expect(presentWindow).toHaveBeenCalledWith(window)
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 2, 'quit', [updating])

    await guard.answer(true)
    expect(calls).toEqual(['stop operations', 'end sessions'])
    expect(electron.app.quit).toHaveBeenCalled()
  })

  it('keeps sessions running when the user cancels quitAndEndSessions', async () => {
    const { window } = fakeWindow()
    const { guard, onCancel, endSessions } = setup({ running: 2, window })
    guard.quitAndEndSessions()
    await guard.answer(false)
    expect(onCancel).toHaveBeenCalled()
    expect(endSessions).not.toHaveBeenCalled()
    expect(electron.app.quit).not.toHaveBeenCalled()
  })

  it('asks with a native dialog when there is no window', async () => {
    electron.dialog.showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false })
    const { guard, endSessions } = setup({ running: 3, window: null })
    guard.quitAndEndSessions()
    expect(electron.dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Quit Hoot?',
        detail: '3 sessions are still running. Quitting will end them.',
        buttons: ['End Sessions and Quit', 'Cancel'],
      }),
    )
    await vi.waitFor(() => expect(electron.app.quit).toHaveBeenCalled())
    expect(endSessions).toHaveBeenCalled()
  })
})

describe('QuitGuard telling that sessions keep running in the background', () => {
  it('tells it once, the first time Hoot quits while sessions run', async () => {
    const { window, send } = fakeWindow()
    const { guard, presentWindow, calls, endSessions } = setup({
      running: 2,
      window,
      noticeShown: false,
    })
    const first = quitEvent()
    guard.intercept(first.event)
    expect(first.preventDefault).toHaveBeenCalled()
    expect(presentWindow).toHaveBeenCalledWith(window)
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 2, 'background', [])

    await guard.answer(true)
    expect(calls).toEqual(['notice shown', 'stop operations'])
    expect(endSessions).not.toHaveBeenCalled()
    expect(electron.app.quit).toHaveBeenCalled()
  })

  it('does not tell it again once the user quit after reading it', async () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({ running: 2, window, noticeShown: true })
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('tells it again the next time when the user kept Hoot running', async () => {
    const { window, send } = fakeWindow()
    const { guard, onCancel, calls } = setup({ running: 1, window, noticeShown: false })
    guard.intercept(quitEvent().event)
    await guard.answer(false)
    expect(onCancel).toHaveBeenCalled()
    expect(calls).toEqual([])

    const again = quitEvent()
    guard.intercept(again.event)
    expect(again.preventDefault).toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('tells nothing while no session runs', () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({ running: 0, window, noticeShown: false })
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('tells it with what is being installed in one question, and stops that as the user quits', async () => {
    const { window, send } = fakeWindow()
    const { guard, calls } = setup({
      running: 1,
      window,
      operations: [updating],
      noticeShown: false,
    })
    guard.intercept(quitEvent().event)
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 1, 'background', [updating])
    // The window's close, then the app's quit, while it waits for the answer.
    const held = quitEvent()
    guard.intercept(held.event)
    expect(held.preventDefault).toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)

    await guard.answer(true)
    expect(calls).toEqual(['notice shown', 'stop operations'])
    expect(electron.app.quit).toHaveBeenCalled()
  })

  it('tells it in a native dialog when there is no window', async () => {
    electron.dialog.showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false })
    const { guard, calls } = setup({ running: 1, window: null, noticeShown: false })
    guard.intercept(quitEvent().event)
    expect(electron.dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'info',
        message: 'Quit Hoot?',
        detail: expect.stringContaining('keeps running in the background'),
        buttons: ['Quit', 'Cancel'],
      }),
    )
    await vi.waitFor(() => expect(electron.app.quit).toHaveBeenCalled())
    expect(calls).toEqual(['notice shown', 'stop operations'])
  })

  it('does not tell it as Hoot restarts into an update, or ends its sessions', async () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({ running: 1, window, noticeShown: false })
    // Installing closes the window, and then quits Hoot.
    const closing = quitEvent()
    const install = vi.fn<() => void>(() => guard.intercept(closing.event))
    guard.restartToUpdate(install)
    expect(install).toHaveBeenCalled()
    expect(closing.preventDefault).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    guard.quitAndEndSessions()
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 1, 'quit', [])
  })

  it('tells it the next time Hoot quits when restarting into an update failed', async () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({ running: 1, window, noticeShown: false })
    guard.restartToUpdate(() => {})
    guard.updateFailed()
    const { event, preventDefault } = quitEvent()
    guard.intercept(event)
    expect(preventDefault).toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith(IpcChannel.confirmQuit, 1, 'background', [])
  })

  it('does not tell it as Hoot restarts once the user agreed to stop what is being installed', async () => {
    const { window, send } = fakeWindow()
    const { guard } = setup({
      running: 1,
      window,
      operations: [updating],
      noticeShown: false,
    })
    const closing = quitEvent()
    guard.restartToUpdate(() => guard.intercept(closing.event))
    await guard.answer(true)
    expect(closing.preventDefault).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
  })
})

import { XIcon } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { messages } from '../../shared/i18n/messages'
import {
  PAIRING_CODE_LENGTH,
  type AddComputerError,
  type AddComputerResult,
} from '../../shared/remote'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusAfterOverlay } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Spinner } from './ui/spinner'

/** Below the window's top row, whose blank parts drag the window, as the other dialogs. */
const DIALOG = 'top-[max(3.5rem,12vh)] translate-y-0 gap-0 p-0'

/** A code as it shows: its two halves apart, "482 913". */
function spacedCode(code: string): string {
  const half = PAIRING_CODE_LENGTH / 2
  return `${code.slice(0, half)} ${code.slice(half)}`
}

function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** The seconds left until `at`, counted down each second. */
function useSecondsUntil(at: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, Math.ceil((at - now) / 1_000))
}

function DialogHeader({ title }: { title: string }) {
  const t = useMessages()
  return (
    <div className="flex items-center gap-1.5 px-4 pt-3">
      <DialogTitle className="text-sm font-normal">{title}</DialogTitle>
      <div className="flex-1" />
      <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={t.common.close} />}>
        <XIcon />
      </DialogClose>
    </div>
  )
}

/** How wide the QR code shows, in pixels. */
const QR_SIZE = 176

/**
 * The QR code a phone scans instead of typing the address and the code:
 * dark on light in either appearance, as cameras read best.
 */
function PairingQr({ link }: { link: string }) {
  return (
    <div className="mb-4 overflow-hidden rounded-lg" data-testid="pairing-qr">
      <QRCodeSVG
        value={link}
        size={QR_SIZE}
        level="M"
        marginSize={4}
        bgColor="#ffffff"
        fgColor="#000000"
      />
    </div>
  )
}

/**
 * The code shown while pairing, with the addresses to type with it on the
 * other computer, and the time it can still be used: a new one shows when
 * it runs out. Too many wrong codes typed stop pairing, until a new code is
 * asked for. Above them, the QR code a phone scans instead.
 */
function PairingCode() {
  const t = useMessages()
  const sharing = useRemoteStore((state) => state.remote?.sharing)
  const openPairing = useRemoteStore((state) => state.openPairing)
  const pairing = sharing?.pairing ?? null
  if (pairing === 'locked') {
    return (
      <div className="flex flex-col items-center gap-3 px-4 pt-6 pb-6" role="alert">
        <span className="text-sm text-muted-foreground">
          {t.computers.pairing.tooManyWrongCodes}
        </span>
        <Button size="sm" onClick={openPairing} data-testid="pairing-new-code">
          {t.computers.pairing.newCode}
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center gap-1 px-4 pt-6 pb-6">
      {pairing === null ? (
        // As high while the code is on its way.
        <div className="mb-4" style={{ width: QR_SIZE, height: QR_SIZE }} />
      ) : (
        pairing.link !== null && <PairingQr link={pairing.link} />
      )}
      <span
        className={cn(
          'font-mono text-4xl font-semibold tracking-[0.12em] tabular-nums select-text',
          // As high while the code is on its way.
          pairing === null && 'invisible',
        )}
        data-testid="pairing-code"
      >
        {spacedCode(pairing?.code ?? '000000')}
      </span>
      {sharing?.addresses.map((address) => (
        <span key={address} className="font-mono text-sm text-muted-foreground select-text">
          {address}
        </span>
      ))}
      {pairing !== null && <Countdown expiresAt={pairing.expiresAt} />}
    </div>
  )
}

function Countdown({ expiresAt }: { expiresAt: number }) {
  const left = useSecondsUntil(expiresAt)
  return (
    <span className="mt-3 text-xs text-muted-foreground tabular-nums">
      {minutesAndSeconds(left)}
    </span>
  )
}

/** The dialog showing the code that pairs a computer with this one, while it is open. */
export function PairingCodeDialog() {
  const t = useMessages()
  const open = useRemoteStore((state) => state.pairingOpen)
  const listening = useRemoteStore((state) => state.remote?.sharing.status === 'listening')
  const closePairing = useRemoteStore((state) => state.closePairing)
  // Sharing went off: there is nothing to pair with.
  useEffect(() => {
    if (open && !listening) closePairing()
  }, [open, listening, closePairing])
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closePairing()}>
      <DialogContent
        showCloseButton={false}
        className={cn(DIALOG, 'sm:max-w-sm')}
        data-testid="pairing-dialog"
      >
        <DialogHeader title={t.computers.pairing.title} />
        {open && <PairingCode />}
      </DialogContent>
    </Dialog>
  )
}

/** Boxes for the pairing code's digits, over one field that takes the typing and pasting. */
function CodeBoxes({
  id,
  value,
  onChange,
  onComplete,
  invalid,
  busy,
  autoFocus,
  inputRef,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  /** The last digit was typed, or the whole code pasted. */
  onComplete: (value: string) => void
  invalid: boolean
  busy: boolean
  autoFocus: boolean
  inputRef: Ref<HTMLInputElement>
}) {
  const [focused, setFocused] = useState(false)
  const current = Math.min(value.length, PAIRING_CODE_LENGTH - 1)
  return (
    <div className={cn('relative flex w-fit items-center gap-1.5', busy && 'opacity-50')}>
      {Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => {
        const digit = value[index] ?? ''
        const active = focused && index === current
        return (
          <Fragment key={index}>
            {index === PAIRING_CODE_LENGTH / 2 && (
              <span className="mx-0.5 h-px w-2 bg-muted-foreground/50" aria-hidden />
            )}
            <span
              className={cn(
                'flex h-9 w-8 items-center justify-center rounded-lg border border-input font-mono text-base font-medium tabular-nums transition-[color,box-shadow] dark:bg-input/30',
                active && 'border-ring ring-3 ring-ring/50',
                invalid && 'border-destructive',
                invalid && active && 'ring-destructive/20',
              )}
              aria-hidden
            >
              {digit === '' && active ? (
                <span className="h-4 w-px animate-pulse bg-foreground" />
              ) : (
                digit
              )}
            </span>
          </Fragment>
        )
      })}
      <input
        ref={inputRef}
        id={id}
        value={value}
        // Not disabled, which would take the focus away from it.
        readOnly={busy}
        autoFocus={autoFocus}
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        // A space or a dash pasted along with the digits is dropped.
        maxLength={PAIRING_CODE_LENGTH + 1}
        aria-invalid={invalid || undefined}
        className="absolute inset-0 w-full cursor-default opacity-0"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const next = event.target.value.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH)
          onChange(next)
          if (next.length === PAIRING_CODE_LENGTH && value.length < PAIRING_CODE_LENGTH) {
            onComplete(next)
          }
        }}
        data-testid="add-computer-code"
      />
    </div>
  )
}

/** A failure to add a computer, with the address it was tried at. */
interface Problem {
  error: AddComputerError
  address: string
  localNetwork: boolean
}

function problemText({ error, address, localNetwork }: Problem): string {
  const t = messages().computers.problems
  switch (error) {
    case 'invalid-address':
      return t.invalidAddress
    case 'unreachable':
      return localNetwork ? t.needsLocalNetwork : t.unreachable(address)
    case 'not-sharing':
      return t.notSharing(address)
    case 'not-hoot':
      return t.notHoot(address)
    case 'self':
      return t.self
    case 'update-here':
      return t.updateHere
    case 'update-there':
      return t.updateThere
    case 'wrong-code':
      return t.wrongCode
    case 'expired':
      return t.expired
    case 'locked':
      return t.locked
  }
}

/** Whether a failure is the code's, which the user types again. */
const isCodeError = (error: AddComputerError | undefined) =>
  error === 'wrong-code' || error === 'expired' || error === 'locked'

function ProblemNote({ problem }: { problem: Problem }) {
  const t = useMessages()
  return (
    <div
      role="alert"
      className="flex min-h-9 items-center gap-3 rounded-md bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
      data-testid="add-computer-problem"
      data-error={problem.error}
    >
      <span className="min-w-0 flex-1">{problemText(problem)}</span>
      {problem.localNetwork && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => api.openLocalNetworkSettings()}
        >
          {t.computers.openSystemSettings}
        </Button>
      )}
    </div>
  )
}

/** The Add Computer dialog's form: the address and the code, and Connect. */
function AddComputerForm({ initialAddress }: { initialAddress: string }) {
  const t = useMessages()
  const addComputer = useRemoteStore((state) => state.addComputer)
  const [address, setAddress] = useState(initialAddress)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const addressId = useId()
  const codeId = useId()

  const connect = async (typed = code) => {
    if (busy || address.trim() === '') return
    if (typed.length < PAIRING_CODE_LENGTH) {
      codeRef.current?.focus()
      return
    }
    setBusy(true)
    setProblem(null)
    let result: AddComputerResult
    try {
      result = await addComputer(address.trim(), typed)
    } catch {
      result = { ok: false, error: 'unreachable' }
    }
    setBusy(false)
    if (result.ok) return
    setProblem({
      error: result.error,
      address: address.trim(),
      localNetwork: result.localNetwork === true,
    })
    if (isCodeError(result.error)) setCode('')
  }
  // A code to type again takes the focus, once the field can take it.
  useEffect(() => {
    if (isCodeError(problem?.error)) codeRef.current?.focus()
  }, [problem])

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        void connect()
      }}
    >
      <div className="grid gap-4 px-4 pt-4 pb-4">
        <div className="grid gap-2">
          <Label htmlFor={addressId}>{t.computers.address}</Label>
          <Input
            id={addressId}
            value={address}
            onChange={(event) => {
              setAddress(event.target.value)
              setProblem(null)
            }}
            readOnly={busy}
            autoFocus={initialAddress === ''}
            spellCheck={false}
            autoComplete="off"
            placeholder="192.168.1.20"
            className="font-mono"
            data-testid="add-computer-address"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={codeId}>{t.computers.pairingCode}</Label>
          <CodeBoxes
            id={codeId}
            inputRef={codeRef}
            value={code}
            onChange={(value) => {
              setCode(value)
              if (isCodeError(problem?.error)) setProblem(null)
            }}
            onComplete={(value) => void connect(value)}
            invalid={isCodeError(problem?.error)}
            busy={busy}
            // The address of a computer paired again is known already.
            autoFocus={initialAddress !== ''}
          />
        </div>
        {problem !== null && <ProblemNote problem={problem} />}
      </div>
      <DialogFooter className="m-0 flex-row items-center justify-end gap-3 px-4 py-3 sm:flex-row">
        <Button
          type="submit"
          size="sm"
          disabled={busy || address.trim() === '' || code.length < PAIRING_CODE_LENGTH}
          data-testid="add-computer-connect"
        >
          {busy && <Spinner />}
          {busy ? t.computers.connecting : t.computers.connect}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * The Add Computer dialog: the address of a computer sharing, and the code
 * it shows, pair this one with it and add it. For a computer that no longer
 * knows this one, it pairs that one again, at the address it had.
 */
export function AddComputerDialog() {
  const t = useMessages()
  const adding = useRemoteStore((state) => state.adding)
  const closeAddComputer = useRemoteStore((state) => state.closeAddComputer)
  // What it was opened for, kept while it closes, and how many times it opened.
  const [shown, setShown] = useState(adding)
  const [openings, setOpenings] = useState(0)
  if (adding !== null && adding !== shown) {
    setShown(adding)
    setOpenings(openings + 1)
  }
  const replacing = shown?.replacing ?? null
  return (
    <Dialog open={adding !== null} onOpenChange={(open) => !open && closeAddComputer()}>
      <DialogContent
        showCloseButton={false}
        className={cn(DIALOG, 'sm:max-w-md')}
        finalFocus={focusAfterOverlay}
        data-testid="add-computer-dialog"
      >
        <DialogHeader
          title={
            replacing === null ? t.computers.addComputer : t.computers.pairAgain(replacing.name)
          }
        />
        {shown !== null && (
          <AddComputerForm
            // Afresh each time it opens.
            key={openings}
            initialAddress={replacing?.address ?? ''}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

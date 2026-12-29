import { Cancel01Icon, Copy01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { QRCodeSVG } from 'qrcode.react'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { messages } from '../../shared/i18n/messages'
import {
  PAIRING_CODE_LENGTH,
  pairingAddress,
  readPairingLink,
  type AddComputerError,
  type AddComputerResult,
  type SharingState,
} from '../../shared/remote'
import { api } from '../lib/api'
import { useCopied } from '../lib/copied'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusAfterOverlay } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { Icon } from './icon'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Spinner } from './ui/spinner'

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
    // Over the fade below it, which would cut off the ring of its button.
    <div className="relative z-2 flex items-center justify-between gap-1.5 px-4 pt-3">
      <DialogTitle className="text-sm">{title}</DialogTitle>
      <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={t.common.close} />}>
        <Icon icon={Cancel01Icon} />
      </DialogClose>
    </div>
  )
}

function Countdown({ expiresAt }: { expiresAt: number }) {
  return (
    <span className="mr-auto text-xs text-muted-foreground tabular-nums">
      {minutesAndSeconds(useSecondsUntil(expiresAt))}
    </span>
  )
}

/** Copies the link, and says so for a moment, at the width it has either way. */
function CopyLink() {
  const t = useMessages()
  const copyPairingLink = useRemoteStore((state) => state.copyPairingLink)
  const [copied, markCopied] = useCopied()
  const label = 'col-start-1 row-start-1 flex items-center justify-center gap-1'
  return (
    <Button
      variant="outline"
      size="sm"
      className="grid"
      onClick={() => {
        copyPairingLink()
        markCopied()
      }}
      data-testid="pairing-copy-link"
    >
      <span className={cn(label, copied && 'invisible')}>
        <Icon icon={Copy01Icon} />
        {t.computers.pairing.copyLink}
      </span>
      <span className={cn(label, !copied && 'invisible')}>
        <Icon icon={Tick02Icon} />
        {t.computers.pairing.copied}
      </span>
    </Button>
  )
}

/** Why no code shows, if there is a reason; `null` as well while one is on its way. */
function pairingProblem({ status, error, pairing }: SharingState): string | null {
  const t = messages().computers.pairing
  if (status === 'failed') return error
  if (pairing === 'locked') return t.tooManyWrongCodes
  return pairing !== null && pairing.link === null ? t.noNetwork : null
}

/** Puts a new code in the place of the one shown, or of the reason why none is. */
function NewCode({ variant }: { variant: 'ghost' | 'outline' }) {
  const t = useMessages()
  const openPairing = useRemoteStore((state) => state.openPairing)
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={() => void openPairing()}
      data-testid="pairing-new-code"
    >
      {t.computers.pairing.newCode}
    </Button>
  )
}

/**
 * What pairs a device with this computer: the QR code a phone scans, the
 * code and the addresses to type instead, and the link to copy, for as long
 * as the time says; a new code shows when it runs out. In a low window, the
 * QR code gives way, as far as a camera still reads it well.
 */
function PairingCode({ sharing }: { sharing: SharingState }) {
  const problem = pairingProblem(sharing)
  const pairing = sharing.pairing === 'locked' ? null : sharing.pairing
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pl-4 scrollbar-pr-4 fade-y-4/popover before:-mb-5 after:-mt-4">
      <div className="[container-type:size] flex aspect-square min-h-48 items-center justify-center rounded-lg bg-muted/50 p-6">
        {problem !== null ? (
          <div className="flex flex-col items-center gap-3 text-center" role="alert">
            <span className="text-sm text-muted-foreground">{problem}</span>
            <NewCode variant="outline" />
          </div>
        ) : (
          pairing?.link != null && (
            <QRCodeSVG
              value={pairing.link}
              level="M"
              marginSize={4}
              // Dark on light in either appearance, as cameras read best.
              bgColor="#ffffff"
              fgColor="#000000"
              className="size-[min(100cqw,100cqh)] rounded-md"
              data-testid="pairing-qr"
            />
          )
        )}
      </div>
      {problem === null && (
        // In its place already while the code is on its way.
        <div className={cn('flex flex-col gap-4', pairing === null && 'invisible')}>
          <div className="flex items-center justify-between gap-4 font-mono select-text">
            <span
              className="text-2xl font-semibold tracking-[0.08em] tabular-nums"
              data-testid="pairing-code"
            >
              {spacedCode(pairing?.code ?? '000000')}
            </span>
            <span
              className="flex flex-col items-end text-sm text-muted-foreground"
              data-testid="pairing-addresses"
            >
              {sharing.addresses.map((address) => (
                <span key={address}>{address}</span>
              ))}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {/* Anew for each code: the seconds count from when it shows, and its link is not copied yet. */}
            {pairing !== null && (
              <Countdown key={pairing.expiresAt} expiresAt={pairing.expiresAt} />
            )}
            <NewCode variant="ghost" />
            <CopyLink key={pairing?.code} />
          </div>
        </div>
      )}
    </div>
  )
}

/** The dialog showing what pairs a device with this computer, while it is open. */
export function PairingCodeDialog() {
  const t = useMessages()
  const open = useRemoteStore((state) => state.pairingOpen)
  const sharing = useRemoteStore((state) => state.remote?.sharing)
  const closePairing = useRemoteStore((state) => state.closePairing)
  // The code ends as the dialog closes, which shows it until it has faded out.
  const [shown, setShown] = useState(sharing)
  if (open && sharing !== shown) setShown(sharing)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closePairing()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100%-2rem)] flex-col gap-0 p-0"
        data-testid="pairing-dialog"
      >
        <DialogHeader title={t.computers.pairing.title} />
        {shown !== undefined && <PairingCode sharing={shown} />}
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
    case 'invalid-link':
      return t.invalidLink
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
      className="-mt-2 flex items-center gap-3 text-xs text-destructive"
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

/** The address of a pairing link, as a failure names it. */
function addressOf(link: string): string {
  const target = readPairingLink(link.trim())
  return target === null ? '' : pairingAddress(target)
}

/**
 * The Add Computer dialog's form: the link a computer gives to pair with
 * it, or its address and the code it shows; and Connect.
 */
function AddComputerForm({ initialAddress }: { initialAddress: string }) {
  const t = useMessages()
  const addComputer = useRemoteStore((state) => state.addComputer)
  const addComputerByLink = useRemoteStore((state) => state.addComputerByLink)
  // The address of a computer paired again is known already.
  const [byLink, setByLink] = useState(initialAddress === '')
  const [link, setLink] = useState('')
  const [address, setAddress] = useState(initialAddress)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const linkId = useId()
  const addressId = useId()
  const codeId = useId()
  const ready = byLink
    ? link.trim() !== ''
    : address.trim() !== '' && code.length === PAIRING_CODE_LENGTH

  const connect = async (typed = code) => {
    if (busy || (byLink ? link : address).trim() === '') return
    if (!byLink && typed.length < PAIRING_CODE_LENGTH) {
      codeRef.current?.focus()
      return
    }
    setBusy(true)
    setProblem(null)
    let result: AddComputerResult
    try {
      result = await (byLink ? addComputerByLink(link) : addComputer(address.trim(), typed))
    } catch {
      result = { ok: false, error: 'unreachable' }
    }
    setBusy(false)
    if (result.ok) return
    setProblem({
      error: result.error,
      address: byLink ? addressOf(link) : address.trim(),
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
      <div className="grid gap-4 px-4 pt-4 pb-3">
        {byLink ? (
          <div className="grid gap-2">
            <Label htmlFor={linkId}>{t.computers.pairingLink}</Label>
            <Input
              id={linkId}
              value={link}
              onChange={(event) => {
                setLink(event.target.value)
                setProblem(null)
              }}
              readOnly={busy}
              autoFocus
              aria-invalid={problem !== null || undefined}
              spellCheck={false}
              autoComplete="off"
              placeholder="hoot://pair?…"
              className="font-mono"
              data-testid="add-computer-link"
            />
          </div>
        ) : (
          <>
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
                autoFocus={address === ''}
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
                autoFocus={address !== ''}
              />
            </div>
          </>
        )}
        {problem !== null && <ProblemNote problem={problem} />}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mt-2 -ml-2.5 justify-self-start text-muted-foreground"
          disabled={busy}
          onClick={() => {
            setByLink(!byLink)
            setProblem(null)
          }}
          data-testid="add-computer-other-way"
        >
          {byLink ? t.computers.usePairingCode : t.computers.usePairingLink}
        </Button>
      </div>
      <DialogFooter className="m-0 flex-row items-center justify-end px-4 py-3 sm:flex-row">
        <DialogClose
          render={<Button type="button" variant="outline" size="sm" />}
          data-testid="add-computer-cancel"
        >
          {t.common.cancel}
        </DialogClose>
        <Button
          type="submit"
          size="sm"
          disabled={busy || !ready}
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
 * The Add Computer dialog: the link of a computer sharing, or its address
 * and the code it shows, pairs this one with it and adds it. For a computer
 * that no longer knows this one, it pairs that one again, at the address it
 * had.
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
        className="gap-0 p-0 sm:max-w-md"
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

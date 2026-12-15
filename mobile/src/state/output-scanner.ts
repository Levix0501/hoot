/**
 * What the phone reads of a session's output without a terminal to parse
 * it, as the session's light and name need it: the operating system
 * commands that set its title (OSC 0 and 2) and that its programs report
 * their status with (OSC 7501, see `src/shared/program-status.ts`), and the
 * full reset (RIS) that drops what they reported. It follows how xterm.js's
 * parser reads them: an OSC ends at BEL or ST (`ESC \`, or its C1 form);
 * CAN and SUB, or an ESC that does not start ST, abort it; the strings of
 * DCS, SOS, PM and APC are passed over.
 */

export interface ScannedOutput {
  /** An OSC whose number and text were read: `7501` and the report, `0` or `2` and a title. */
  osc(ident: number, text: string): void
  /** A full reset of the terminal. */
  reset(): void
}

const ESC = 0x1b
const BEL = 0x07
const CAN = 0x18
const SUB = 0x1a
const C1_DCS = 0x90
const C1_SOS = 0x98
const C1_ST = 0x9c
const C1_OSC = 0x9d
const C1_PM = 0x9e
const C1_APC = 0x9f

/** The longest OSC kept: more than any report or title takes; the rest of a longer one is passed over. */
const MAX_OSC = 16_384

/** The OSCs read; others are passed over. */
const READ_OSCS = new Set([0, 2, 7501])

/** Where the scanner is in a sequence. */
const State = {
  Ground: 0,
  Escape: 1,
  Osc: 2,
  OscEscape: 3,
  String: 4,
  StringEscape: 5,
} as const

type State = (typeof State)[keyof typeof State]

/** Reads a session's output, chunk by chunk, as it comes. */
export class OutputScanner {
  private state: State = State.Ground
  private osc = ''
  private oscTooLong = false

  constructor(private readonly scanned: ScannedOutput) {}

  write(data: string): void {
    for (let index = 0; index < data.length; index++) {
      const code = data.charCodeAt(index)
      switch (this.state) {
        case State.Ground:
          if (code === ESC) this.state = State.Escape
          else if (code === C1_OSC) this.startOsc()
          else if (code === C1_DCS || code === C1_SOS || code === C1_PM || code === C1_APC) {
            this.state = State.String
          }
          break
        case State.Escape:
          this.escape(code)
          break
        case State.Osc:
          if (code === BEL || code === C1_ST) this.endOsc()
          else if (code === ESC) this.state = State.OscEscape
          else if (code === CAN || code === SUB) this.state = State.Ground
          else index = this.takeOsc(data, index)
          break
        case State.OscEscape:
          if (code === 0x5c) this.endOsc()
          else this.escape(code)
          break
        case State.String:
          if (code === ESC) this.state = State.StringEscape
          else if (code === C1_ST || code === CAN || code === SUB) this.state = State.Ground
          break
        case State.StringEscape:
          if (code === 0x5c) this.state = State.Ground
          else this.escape(code)
          break
      }
    }
  }

  /** The character after an ESC. */
  private escape(code: number): void {
    switch (code) {
      case 0x5d: // ]
        this.startOsc()
        return
      case 0x50: // P
      case 0x58: // X
      case 0x5e: // ^
      case 0x5f: // _
        this.state = State.String
        return
      case 0x63: // c
        this.state = State.Ground
        this.scanned.reset()
        return
      case ESC:
        this.state = State.Escape
        return
      default:
        this.state = State.Ground
    }
  }

  private startOsc(): void {
    this.state = State.Osc
    this.osc = ''
    this.oscTooLong = false
  }

  /**
   * Takes the OSC's characters from `index` up to the next that ends or
   * aborts it, and gives the index of the last it took.
   */
  private takeOsc(data: string, index: number): number {
    // Most of an OSC is plain text: taken in one slice, not a character at a time.
    let end = index + 1
    while (end < data.length) {
      const code = data.charCodeAt(end)
      if (code === BEL || code === ESC || code === C1_ST || code === CAN || code === SUB) break
      end++
    }
    if (!this.oscTooLong) {
      this.osc += data.slice(index, end)
      if (this.osc.length > MAX_OSC) {
        this.oscTooLong = true
        this.osc = ''
      }
    }
    return end - 1
  }

  private endOsc(): void {
    this.state = State.Ground
    if (this.oscTooLong) return
    const text = this.osc
    this.osc = ''
    const separator = text.indexOf(';')
    if (separator === -1) return
    const identText = text.slice(0, separator)
    if (!/^\d{1,5}$/.test(identText)) return
    const ident = Number(identText)
    if (READ_OSCS.has(ident)) this.scanned.osc(ident, text.slice(separator + 1))
  }
}

/**
 * Pi's conversation as a chat view shows it: what the rows Hoot's extension
 * makes of it (see resources/pi-extension/chat-view.ts) are to the reader.
 */
import type {
  ChatViewItem,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
  ToolCall,
  ToolPart,
} from './chat-view'
import { isChatPicture, withPictures } from './chat-view-pictures'
import {
  changeCall,
  fieldsOf,
  firstLine,
  inputPart,
  itemsOf,
  listOf,
  outputParts,
  pictured,
  subjectOf,
  textOf,
  toolName,
  type Fields,
  type FileChange,
} from './conversation-parts'

/** What Pi tells the model of a picture it made smaller, or into one of another kind. */
const PICTURE_NOTE = /\n*\[Image(?:: original| converted from) [^\]\n]*\]/g
/** A file a message came with, as Pi names it there. */
const FILE = /<file name="([^"\n]+)">([^<\n]*)<\/file>\n?/g
/** A skill a message calls, as Pi writes it out for the model; what the user wrote after its name comes after it. */
const SKILL = /<skill name="([^"\n]+)" location="[^"\n]*">\n[\s\S]*?\n<\/skill>(\n\n)?/g

/** What a message of the user's says, or several of them, as they wrote it, with the pictures it has. */
export function piMessageText(text: string): string {
  const pictures: string[] = []
  const words = text
    .replace(PICTURE_NOTE, '')
    .replace(FILE, (named, path: string, rest: string) => {
      if (!isChatPicture(path)) return named
      pictures.push(path)
      // Why the model did not get it.
      return rest === '' ? '' : `${rest}\n`
    })
    .replace(SKILL, (_, name: string, more?: string) => `/skill:${name}${more ? ' ' : ''}`)
  return withPictures(words.trim(), pictures)
}

/**
 * The conversation of `rows`: what the user and Pi wrote, and in between the
 * tool calls Pi made one after the other, each with what came of it. While
 * `busy`, a call nothing came of yet runs.
 */
export function piItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  return itemsOf(rows, {
    message: (id, text) => ({ kind: 'message', id, text: piMessageText(text) }),
    calls: (use, result) => callsOf(use, result, busy),
  })
}

/** Code to see of a call, if any, in the language of the file `name`. */
function code(text: unknown, name: string): ToolPart[] {
  return textOf(text) === '' ? [] : [{ kind: 'code', text: textOf(text), name }]
}

/** What an edit did to the file at `path`, by the patch Pi made of it; `null` where there is none. */
function changeOf(path: string, result: ChatViewToolResult | null): FileChange | null {
  const lines = textOf(fieldsOf(result?.result).patch).split('\n')
  const first = lines.findIndex((line) => line.startsWith('@@'))
  if (first === -1) return null
  const places = lines.slice(first)
  const count = (sign: string) => places.filter((line) => line.startsWith(sign)).length
  return {
    path,
    movedTo: '',
    type: 'update',
    added: count('+'),
    removed: count('-'),
    diff: places.join('\n'),
  }
}

/** The texts an edit is to put in place of others, for which some models give one of them alone. */
function editParts(path: string, input: Fields): ToolPart[] {
  const edits = Array.isArray(input.edits) ? listOf(input.edits) : [fieldsOf(input.edits), input]
  return edits.flatMap(({ oldText, newText }): ToolPart[] => {
    const [before, after] = [textOf(oldText), textOf(newText)]
    return before === after ? [] : [{ kind: 'edit', name: path, before, after }]
  })
}

/** What a call shows as: itself, and after a script the calls that one made. */
function callsOf(
  { id, name: tool, input }: ChatViewToolUse,
  result: ChatViewToolResult | null,
  busy: boolean,
): ToolCall[] {
  const given = fieldsOf(input)
  const failed = result?.isError === true
  const output = result?.text === '(no output)' ? [] : outputParts(result?.text, failed)
  const make = (name: string, subject: unknown, more: Partial<ToolCall> = {}): ToolCall => ({
    id,
    name,
    subject: firstLine(textOf(subject)),
    file: null,
    lines: null,
    status: failed ? 'failed' : result === null && busy ? 'running' : 'done',
    parts: output,
    ...pictured(result?.pictures),
    ...more,
  })
  const path = textOf(given.path) || textOf(given.file_path)
  const file = path || null
  switch (tool) {
    case 'bash':
      return [
        make('Bash', given.command, { parts: [...code(given.command, 'command.sh'), ...output] }),
      ]
    case 'powershell':
      return [
        make('PowerShell', given.command, {
          parts: [...code(given.command, 'command.ps1'), ...output],
        }),
      ]
    case 'read':
      // Of a picture it says no more than that it is one.
      return [make('Read', path, { file, ...(result?.pictures && { parts: [] }) })]
    case 'ls':
      return [make('List', path || '.', { file })]
    case 'find':
      return [make('Find', given.pattern)]
    case 'grep':
      return [make('Grep', given.pattern)]
    case 'edit': {
      const change = changeOf(path, result)
      if (change !== null) return [changeCall(id, change, 'done')]
      return [
        make('Edit', path, {
          file,
          parts: [...editParts(path, given), ...(failed ? output : [])],
        }),
      ]
    }
    case 'write':
      return [
        make('Write', path, {
          file,
          parts: [...code(given.content, path), ...(failed ? output : [])],
        }),
      ]
    case 'codemode': {
      const script = make('Script', given.code, {
        parts: [...code(given.code, 'script.js'), ...output],
      })
      const calls = listOf(fieldsOf(result?.result).calls).flatMap((call) => {
        const use = { id: textOf(call.id), name: textOf(call.name), input: call.arguments }
        const text = textOf(call.error)
        return callsOf(use, { id: use.id, text, isError: call.status === 'error' }, false)
      })
      return [script, ...calls]
    }
    default:
      return [
        make(toolName(tool), subjectOf(given), {
          parts: [...(Object.keys(given).length === 0 ? [] : [inputPart(given)]), ...output],
        }),
      ]
  }
}

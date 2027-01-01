import { Folder01Icon, InternetIcon } from '@hugeicons/core-free-icons'
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { isLoopbackLink } from '../../../shared/browser'
import { entryName, isFolderPath } from '../../../shared/files'
import { api } from '../../lib/api'
import { splitPath } from '../../lib/call-words'
import type { FileMention } from '../../lib/file-mentions'
import { readPreview, type FilePlace } from '../../lib/file-previews'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useNamedFile } from '../../store/named-files'
import { useSiteIcon } from '../../store/site-icons'
import { FileTypeIcon } from '../file-type-icon'
import { Icon } from '../icon'
import { HoverCardTrigger } from '../ui/hover-card'
import { useChatSession } from './chat-session'

/** How long the pointer rests on the name of a file until it gives a look into it. */
const PREVIEW_DELAY_MS = 400

/** What a click leads to a file or a page from. */
const LEADS =
  'cursor-pointer border-b border-foreground/20 text-foreground transition-colors outline-none hover:border-foreground/70 focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * The icon that a name starts with: as large as the text it is in, and on its
 * line, never the last on that. What it leaves out of the name, `before`, is
 * copied with it.
 */
function Lead({ before = '', children }: { before?: string; children: ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      {before !== '' && <span className="text-[0px] leading-none">{before}</span>}
      <span className="mr-[0.3em] select-none [&_:is(svg,img)]:inline-block [&_:is(svg,img)]:size-[1.07em] [&_:is(svg,img)]:align-[-0.16em]">
        {children}
        {/* A word joiner: what follows is not on a line of its own. */}
        {'\u2060'}
      </span>
    </span>
  )
}

/** The name of a file or a folder, whose path ends with a slash, after its icon. */
export function EntryName({ path }: { path: string }) {
  const name = entryName(path)
  return (
    <>
      <Lead>
        {isFolderPath(path) ? <Icon icon={Folder01Icon} /> : <FileTypeIcon name={name} />}
      </Lead>
      {name}
    </>
  )
}

/**
 * The name of a file that is there, which a click opens beside the session,
 * and which gives a look into it under the pointer; what is written as
 * `children` where that is not its path.
 */
export function FileLink({
  file,
  mention,
  children,
}: {
  file: string
  mention: FileMention
  children?: ReactNode
}) {
  const { id, preview } = useChatSession()
  const openNamedFile = useAppStore((state) => state.openNamedFile)
  const { path, place, line } = mention
  const { name } = splitPath(path)
  const at: FilePlace = { file, line }
  const open = () => {
    preview.close()
    void openNamedFile(id, file, line ?? undefined)
  }
  return (
    <HoverCardTrigger
      handle={preview}
      payload={at}
      delay={PREVIEW_DELAY_MS}
      render={<span role="link" tabIndex={0} />}
      className={LEADS}
      onPointerEnter={() => void readPreview(at)}
      onFocus={() => void readPreview(at)}
      onPointerDown={() => preview.close()}
      onClick={open}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Enter') open()
      }}
      data-file={file}
      data-testid="chat-file"
    >
      <Lead before={children === undefined ? path.slice(0, path.length - name.length) : ''}>
        <FileTypeIcon name={name} />
      </Lead>
      {children ?? (
        <>
          {name}
          <span className="text-muted-foreground">{place}</span>
        </>
      )}
    </HoverCardTrigger>
  )
}

/** A file that an agent names: `otherwise` while no such file is there. */
export function NamedFile({
  mention,
  otherwise,
  children,
}: {
  mention: FileMention
  otherwise: ReactNode
  children?: ReactNode
}) {
  const { id } = useChatSession()
  const file = useNamedFile(id, mention.path)
  if (file === null) return otherwise
  return (
    <FileLink file={file} mention={mention}>
      {children}
    </FileLink>
  )
}

/** A file, as `children`, which opens it while it is there. */
function FileButton({ path, children }: { path: string; children: ReactNode }) {
  const { id } = useChatSession()
  const openNamedFile = useAppStore((state) => state.openNamedFile)
  const file = useNamedFile(id, path)
  if (file === null) return children
  return (
    <button
      type="button"
      className="flex min-w-0 cursor-pointer rounded-sm transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      onClick={() => void openNamedFile(id, file)}
      data-file={file}
      data-testid="chat-card-file"
    >
      {children}
    </button>
  )
}

/** The file that a card is about, by its name, which opens it while it is there. */
export function FileName({ path }: { path: string }) {
  const { name } = splitPath(path)
  return (
    <FileButton path={path}>
      <span className="flex min-w-0 items-center gap-1.5" data-user-text="">
        <FileTypeIcon name={name} className="size-3.5" />
        <span className="truncate">{name}</span>
      </span>
    </FileButton>
  )
}

/** The icon of the site the page at `address` is of, or a globe. */
export function SiteIcon({ address, className }: { address: string; className?: string }) {
  const icon = useSiteIcon(address)
  if (icon === null) {
    return (
      <Icon
        icon={InternetIcon}
        className={cn('size-4 shrink-0 text-muted-foreground', className)}
        strokeWidth={1.5}
      />
    )
  }
  return (
    <img
      src={icon.url}
      alt=""
      draggable={false}
      className={cn(
        'size-4 shrink-0 rounded-[3px] object-contain',
        icon.tone === 'dark' && 'dark:invert',
        icon.tone === 'light' && 'invert dark:invert-0',
        className,
      )}
    />
  )
}

/** Opens a page an agent links to: one on this computer beside its session, and any other in the default browser. */
export function openAddress(sessionId: string, address: string): void {
  if (isLoopbackLink(address)) useAppStore.getState().openLinkedPage(sessionId, address)
  else api.openExternalLink(address)
}

/** What leads to the page at `address`, which goes by `label` once its link is copied. */
export function ToPage({
  address,
  label,
  className,
  children,
}: {
  address: string
  label: string
  className?: string
  children: ReactNode
}) {
  const { id } = useChatSession()
  return (
    <a
      href={address}
      className={className}
      draggable={false}
      // The window itself never follows a link.
      onClick={(event: MouseEvent) => {
        event.preventDefault()
        openAddress(id, address)
      }}
      onAuxClick={(event: MouseEvent) => event.preventDefault()}
      data-page={address}
      data-label={label}
      data-testid="chat-link"
    >
      {children}
    </a>
  )
}

/** A link to the page at `address`; one that says no more than that shows it without its protocol, and where on its site it is fainter. */
export function PageLink({
  address,
  text,
  children,
}: {
  address: string
  text: string
  children: ReactNode
}) {
  const isAddress = /^(?:https?:\/\/|www\.)\S+$/i.test(text)
  const protocol = isAddress ? (/^https?:\/\//i.exec(text)?.[0] ?? '') : ''
  const path = protocol.length + new URL(address).host.length
  return (
    <ToPage address={address} label={text} className={LEADS}>
      <Lead before={protocol}>
        <SiteIcon address={address} />
      </Lead>
      {isAddress ? (
        <>
          {text.slice(protocol.length, path)}
          <span className="text-muted-foreground">{text.slice(path)}</span>
        </>
      ) : (
        children
      )}
    </ToPage>
  )
}

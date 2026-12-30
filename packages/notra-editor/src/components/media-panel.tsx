import type { PopoverRoot } from "@base-ui/react/popover"
import type { Editor } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { LinkIcon, UploadIcon } from "lucide-react"
import { type ChangeEvent, type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react"

import { useDictionary } from "#components/dictionary-context.tsx"
import { Button } from "#components/ui/button.tsx"
import { FieldDescription } from "#components/ui/field.tsx"
import { InputGroup, InputGroupAddon, InputGroupInput } from "#components/ui/input-group.tsx"
import { Popover, PopoverContent } from "#components/ui/popover.tsx"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx"
import {
  canUploadMedia,
  findPlaceholder,
  getPlaceholderStore,
  type PlaceholderMedia,
  replacePlaceholder,
  uploadToPlaceholder,
} from "#extensions/media-placeholder.ts"
import { getVideoSource } from "#extensions/video-embed.ts"

type MediaPanelTab = "upload" | "link"

/** Returns the `src` to store for a link: videos of YouTube, Vimeo and Bilibili are played in their players. */
function getSource(media: PlaceholderMedia, link: string): string {
  return media === "video" ? getVideoSource(link) : link.trim()
}

/** Returns a function that finds the element of `placeholder`, looking where it was found last first. */
function createPlaceholderLocator(editor: Editor, placeholder: ProseMirrorNode): () => HTMLElement | null {
  let last = -1
  return () => {
    if (editor.isDestroyed) return null
    const { doc } = editor.state
    if (last < 0 || last >= doc.content.size || doc.nodeAt(last) !== placeholder) {
      last = findPlaceholder(doc, placeholder) ?? -1
    }
    const dom = last < 0 ? null : editor.view.nodeDOM(last)
    return dom instanceof HTMLElement ? dom : null
  }
}

/**
 * The panel of the placeholders of a media (images or videos), opened below a
 * placeholder when it is inserted, clicked, or selected and Enter is pressed.
 * Like in Notion, its tabs upload the media or embed it from a link in place
 * of the placeholder. It opens on the upload tab, which has the focus when
 * the keyboard opened the panel, and choosing the link tab focuses its input.
 * When files cannot be uploaded (videos need an `uploadVideo` handler), the
 * panel only has the link. Closing the panel keeps the placeholder.
 */
export function MediaPanel({ editor, media }: { editor: Editor; media: PlaceholderMedia }) {
  const dictionary = useDictionary()
  const strings = dictionary[media]
  const [placeholder, setPlaceholder] = useState<ProseMirrorNode | null>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<MediaPanelTab>("upload")
  const [url, setUrl] = useState("")
  const popupRef = useRef<HTMLDivElement>(null)
  const uploadTabRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pointerRef = useRef(false)
  const hintId = useId()
  // The handlers of the editor can change: read when the panel is rendered.
  const canUpload = canUploadMedia(editor, media)

  // Whether the last input was a pointer press. The panel that it opens
  // focuses itself rather than its tab, which would show a focus ring.
  useEffect(() => {
    const onPointerDown = () => {
      pointerRef.current = true
    }
    const onKeyDown = () => {
      pointerRef.current = false
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
    }
  }, [])

  useEffect(() => {
    const store = getPlaceholderStore(editor, media)
    return store.onOpen((node) => {
      if (store.shown === node) return
      setPlaceholder(node)
      setTab(canUploadMedia(editor, media) ? "upload" : "link")
      setUrl("")
      setOpen(true)
    })
  }, [editor, media])

  // Tells the placeholders which one has its panel open.
  useEffect(() => {
    const store = getPlaceholderStore(editor, media)
    const shown = open ? placeholder : null
    store.shown = shown
    return () => {
      if (store.shown === shown) store.shown = null
    }
  }, [editor, media, open, placeholder])

  // The panel closes when its placeholder leaves the document (replaced, deleted or undone).
  useEffect(() => {
    if (!open || !placeholder) return
    const closeWhenRemoved = () => {
      if (findPlaceholder(editor.state.doc, placeholder) === null) setOpen(false)
    }
    editor.on("transaction", closeWhenRemoved)
    return () => {
      editor.off("transaction", closeWhenRemoved)
    }
  }, [editor, open, placeholder])

  // The link is typed or pasted right after choosing its tab.
  useEffect(() => {
    if (open && tab === "link") inputRef.current?.focus()
  }, [open, tab])

  const anchor = useMemo(() => {
    if (!placeholder) return null
    const locate = createPlaceholderLocator(editor, placeholder)
    // The last place of the placeholder, where the panel closes when the placeholder is gone.
    let rect = new DOMRect()
    return {
      getBoundingClientRect: () => {
        rect = locate()?.getBoundingClientRect() ?? rect
        return rect
      },
      contextElement: editor.view.dom,
    }
  }, [editor, placeholder])

  const handleOpenChange = (nextOpen: boolean, details: PopoverRoot.ChangeEventDetails) => {
    setOpen(nextOpen)
    if (!nextOpen && details.reason === "escape-key") {
      editor.commands.focus()
    }
  }

  const embed = (event: FormEvent) => {
    event.preventDefault()
    const src = getSource(media, url)
    if (!src || !placeholder) return
    setOpen(false)
    editor
      .chain()
      .focus()
      .command(({ tr }) => replacePlaceholder(tr, placeholder, { src }))
      .run()
  }

  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || !placeholder) return
    // The placeholder shows the upload.
    setOpen(false)
    editor.commands.focus()
    void uploadToPlaceholder(editor, placeholder, file)
  }

  const linkForm = (
    <form onSubmit={embed} className="nt:flex nt:flex-col nt:gap-2">
      <div className="nt:flex nt:items-center nt:gap-2">
        <InputGroup>
          <InputGroupInput
            ref={inputRef}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={strings.urlPlaceholder}
            aria-label={strings.urlPlaceholder}
            aria-describedby={hintId}
          />
          <InputGroupAddon>
            <LinkIcon />
          </InputGroupAddon>
        </InputGroup>
        <Button type="submit">{strings.embed}</Button>
      </div>
      <FieldDescription id={hintId} className="nt:text-xs">
        {strings.linkHint}
      </FieldDescription>
    </form>
  )

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverContent
        ref={popupRef}
        anchor={anchor}
        side="bottom"
        align="center"
        sideOffset={8}
        initialFocus={() =>
          !canUpload ? inputRef.current : pointerRef.current ? popupRef.current : uploadTabRef.current
        }
        finalFocus={false}
        aria-label={strings.title}
        className="nt:w-96 nt:max-w-(--available-width) nt:gap-0 nt:p-0"
      >
        {canUpload ? (
          <>
            <Tabs value={tab} onValueChange={(value: MediaPanelTab) => setTab(value)} className="nt:gap-0">
              <TabsList variant="line" className="nt:w-full nt:justify-start nt:border-b nt:px-1">
                <TabsTrigger ref={uploadTabRef} value="upload" className="nt:flex-none">
                  {strings.uploadTab}
                </TabsTrigger>
                <TabsTrigger value="link" className="nt:flex-none">
                  {strings.linkTab}
                </TabsTrigger>
              </TabsList>
              {/* The panels are not focusable themselves: their controls are. */}
              <TabsContent value="upload" tabIndex={-1} className="nt:p-2.5">
                <Button variant="outline" className="nt:w-full" onClick={() => fileInputRef.current?.click()}>
                  <UploadIcon />
                  {strings.upload}
                </Button>
              </TabsContent>
              <TabsContent value="link" tabIndex={-1} className="nt:p-2.5">
                {linkForm}
              </TabsContent>
            </Tabs>
            <input ref={fileInputRef} type="file" accept={`${media}/*`} hidden onChange={upload} />
          </>
        ) : (
          <div className="nt:p-2.5">{linkForm}</div>
        )}
      </PopoverContent>
    </Popover>
  )
}

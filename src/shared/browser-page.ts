/**
 * What a browser tab's page, in Hoot's preload script, and the window showing
 * it tell each other (see `setUpBrowserTabs`). Without imports, as the
 * preload script runs in a sandbox, which loads nothing else.
 */

/** What a note says of the element it is on, as the page tells it. */
export interface NotedElement {
  /** Its tag and its first class, or its id: `button.save`, `div#root`. */
  label: string
  /** Its text, shortened; empty for one without. */
  text: string
  /** Where it is in the page: the tags and classes on the way to it, at most four. */
  selector: string
  /** Its size in CSS pixels, as `123×36`. */
  size: string
  /** A few of its computed styles, as `color #ffffff · background #1447e6`. */
  styles: string
}

/** A note pinned on a page, as the page tells Hoot of it. */
export interface PageNote {
  /** Tells it from the page's other notes for as long as the page is open. */
  id: number
  /** What the user wrote. */
  text: string
  element: NotedElement
}

/** Where an element lies in a page's view, in CSS pixels from the view's top left. */
export interface ViewRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The messages between a browser tab's page, in its preload script, and the
 * window showing it. The page sends through `ipcRenderer.sendToHost`, and the
 * window to the page through the `<webview>`'s `send`.
 */
export const BrowserMessage = {
  /** Page → window: the notes pinned now, in order (`PageNote[]`). */
  notes: 'hoot-browser:notes',
  /** Page → window: whether picking elements to note is on, when the page turned it off itself. */
  annotating: 'hoot-browser:annotating',
  /** Page → window: the answer to a request, by the request's number. */
  reply: 'hoot-browser:reply',
  /** Window → page: turns picking elements to note on or off (`boolean`). */
  annotate: 'hoot-browser:annotate',
  /** Window → page: takes every note away, as once they were sent. */
  clearNotes: 'hoot-browser:clear-notes',
  /**
   * Window → page, a request: shows the element of a note, by its id, in the
   * view, without the notes drawn over the page, and answers where it lies
   * (`ViewRect`, or `null` when the element is no longer in the page); with
   * `null` for the note, puts the page back as it was and draws the notes
   * again.
   */
  frameNote: 'hoot-browser:frame-note',
} as const

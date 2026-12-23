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
  /**
   * Where it is in the page: a selector that matches it alone, of the tags and
   * classes on the way to it, with `>>>` where that goes into a shadow root.
   */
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

/** What the page says in what it draws for notes, in the language of Hoot's interface. */
export interface PageWords {
  /** What the bubble asks for while nothing is written in it. */
  addNote: string
  /** What the bubble's button that takes a note away is called. */
  deleteNote: string
  /** What a note's marker is called, with `{number}` for the number it shows. */
  note: string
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
  /** Window → page: what the page is to say (`PageWords`), once it is ready, and again in another language. */
  words: 'hoot-browser:words',
  /** Window → page: turns picking elements to note on or off (`boolean`). */
  annotate: 'hoot-browser:annotate',
  /** Window → page: takes every note away, as once they were sent. */
  clearNotes: 'hoot-browser:clear-notes',
} as const

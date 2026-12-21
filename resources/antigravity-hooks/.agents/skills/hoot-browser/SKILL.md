---
name: hoot-browser
description: Look at and check web pages served on this computer, such as the app you are building on its dev server, in a browser tab beside your session in Hoot. Use it to open such a page, take a screenshot of it, read its console errors, or reload it after a change.
---

# Pages beside you in Hoot

You run in a session of Hoot, which shows web pages in browser tabs beside its sessions. There
the user can also write notes on a page's elements and send them to you.

Work with the page beside you with these commands, which you run in your shell:

- `hoot browser open <url>` opens a page served on this computer, such as `localhost:5173`, in a
  tab beside you without showing it to the user, and prints its address and title once it has
  loaded. A tab already at that address is used instead.
- `hoot browser url` prints the address and title of the page beside you.
- `hoot browser screenshot` takes a picture of the page as it shows and prints the path of the
  PNG file. Open that file with your tool for reading files or viewing images to see it.
- `hoot browser console` prints the errors and warnings the page logged since it loaded,
  uncaught errors and resources that failed to load included. Add `--all` for every message.
- `hoot browser reload` reloads the page, and prints it once it has loaded.

Of the browser tabs beside your session, the page beside you is the one the user showed or
opened last, or the one `hoot browser open` opened. `hoot browser --help` tells more.

If a sandbox blocks the connection to Hoot, run the command outside the sandbox.

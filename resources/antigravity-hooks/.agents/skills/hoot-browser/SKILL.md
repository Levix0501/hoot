---
name: hoot-browser
description: Look at and check web pages on this computer, such as the app you are building on its dev server or an HTML file, in a browser tab beside your session in Hoot. Use it to open such a page, take a screenshot of it, read its console errors, or reload it after a change.
---

Run these in your shell to work with the page in the browser tab beside your session:

- `hoot browser open <url>` opens a page served on this computer, or an HTML file by its path.
- `hoot browser screenshot` prints the path of a picture of the page. Open that file to see it.
- `hoot browser console` prints its errors and warnings.
- `hoot browser reload` loads it again.
- `hoot browser url` prints its address and title.

`hoot browser --help` tells more.

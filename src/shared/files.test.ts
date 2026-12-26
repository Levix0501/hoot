import { describe, expect, it } from 'vitest'
import {
  editedName,
  entryExtension,
  entryReference,
  entryStem,
  fileNames,
  folderAt,
  isInEntry,
  isMarkdownPath,
  isOutsidePath,
  movesInto,
  newFileName,
  outermostEntries,
  parentPath,
  referencedEntry,
  renamedFile,
  renamedPath,
  shownPath,
} from './files'

const firstOf = (name: string) => [...fileNames(name)].slice(0, 3)

describe('fileNames', () => {
  it('gives the name, then numbers it before its extension', () => {
    expect(firstOf('My notes.md')).toEqual(['My notes.md', 'My notes-1.md', 'My notes-2.md'])
    expect(firstOf('a.tar.gz')).toEqual(['a.tar.gz', 'a.tar-1.gz', 'a.tar-2.gz'])
    expect(firstOf('README')).toEqual(['README', 'README-1', 'README-2'])
    expect(firstOf('.env')).toEqual(['.env', '.env-1', '.env-2'])
  })
})

describe('isMarkdownPath', () => {
  it('knows Markdown files by their extension', () => {
    for (const entry of ['README.md', 'docs/Guide.MD', 'notes.markdown']) {
      expect(isMarkdownPath(entry)).toBe(true)
    }
    for (const entry of ['index.mdx', 'md', 'docs.md/', 'README', 'a.txt']) {
      expect(isMarkdownPath(entry)).toBe(false)
    }
  })
})

describe('newFileName', () => {
  it('takes a name without an extension for that of a Markdown file', () => {
    for (const name of ['周报', 'README', 'v1.2', '2026.12.26 Review', '1. Start', 'Dr. No']) {
      expect(newFileName(name)).toBe(`${name}.md`)
    }
  })

  it('leaves any other name as it was typed', () => {
    for (const name of [
      'notes.MD',
      'node.js',
      'archive.tar.gz',
      'main.c++',
      '.env',
      'Makefile',
      'LICENSE',
      'ends with a dot.',
    ]) {
      expect(newFileName(name)).toBe(name)
    }
  })
})

describe('isOutsidePath', () => {
  it('tells full paths, as macOS and Windows have them, from those of entries', () => {
    for (const path of ['/Users/me/notes.md', 'C:/Users/me/notes.md', '//server/share/a.md']) {
      expect(isOutsidePath(path)).toBe(true)
    }
    for (const path of ['notes.md', 'docs/notes.md', 'docs/', '~/notes.md', 'C:notes.md', '']) {
      expect(isOutsidePath(path)).toBe(false)
    }
  })
})

describe('parentPath', () => {
  it('gives the folder an entry is in', () => {
    expect(parentPath('docs/api/a.md')).toBe('docs/api/')
    expect(parentPath('docs/api/')).toBe('docs/')
    expect(parentPath('a.md')).toBe('')
    expect(parentPath('docs/')).toBe('')
  })
})

describe('folderAt', () => {
  it('gives a folder itself, and the folder that a file is in', () => {
    expect(folderAt('docs/api/')).toBe('docs/api/')
    expect(folderAt('docs/api/a.md')).toBe('docs/api/')
    expect(folderAt('a.md')).toBe('')
    expect(folderAt('')).toBe('')
  })
})

describe('isInEntry', () => {
  it('takes an entry as in itself, and the entries of a folder as in it', () => {
    expect(isInEntry('a.md', 'a.md')).toBe(true)
    expect(isInEntry('docs/', 'docs/')).toBe(true)
    expect(isInEntry('docs/a.md', 'docs/')).toBe(true)
    expect(isInEntry('docs/api/a.md', 'docs/')).toBe(true)
  })

  it('takes nothing else as in it', () => {
    expect(isInEntry('docs.md', 'docs')).toBe(false)
    expect(isInEntry('docs/a.md', 'docs')).toBe(false)
    expect(isInEntry('docs-old/a.md', 'docs/')).toBe(false)
    expect(isInEntry('docs/', 'docs/a.md')).toBe(false)
  })
})

describe('renamedPath', () => {
  it('gives a renamed entry its new path', () => {
    expect(renamedPath('a.ts', 'a.ts', 'b.ts')).toBe('b.ts')
    expect(renamedPath('src/', 'src/', 'lib/')).toBe('lib/')
  })

  it('moves the entries of a renamed folder with it', () => {
    expect(renamedPath('src/a.ts', 'src/', 'lib/')).toBe('lib/a.ts')
    expect(renamedPath('src/deep/', 'src/', 'lib/')).toBe('lib/deep/')
  })

  it('leaves other entries alone', () => {
    expect(renamedPath('src-old/a.ts', 'src/', 'lib/')).toBeNull()
    expect(renamedPath('a.tsx', 'a.ts', 'b.ts')).toBeNull()
  })
})

describe('editedName', () => {
  it('names a Markdown file without its extension, and any other whole', () => {
    expect(editedName('docs/Notes.md')).toBe('Notes')
    expect(editedName('2026.12.26 Meeting.MARKDOWN')).toBe('2026.12.26 Meeting')
    expect(editedName('src/app.test.ts')).toBe('app.test.ts')
    expect(editedName('.env')).toBe('.env')
  })
})

describe('renamedFile', () => {
  it('gives a Markdown file its new path, with the extension it had', () => {
    expect(renamedFile('Untitled.md', 'Meeting')).toBe('Meeting.md')
    expect(renamedFile('docs/a.MD', 'b')).toBe('docs/b.MD')
    expect(renamedFile('a.md', '2026.12.26 Meeting')).toBe('2026.12.26 Meeting.md')
    expect(renamedFile('a.md', 'notes.txt')).toBe('notes.txt.md')
  })

  it('takes an extension of Markdown that was typed', () => {
    expect(renamedFile('a.md', 'b.md')).toBe('b.md')
    expect(renamedFile('a.md', 'b.markdown')).toBe('b.markdown')
  })

  it('gives any other file the name typed', () => {
    expect(renamedFile('src/app.ts', 'main.ts')).toBe('src/main.ts')
    expect(renamedFile('src/app.ts', 'main')).toBe('src/main')
    expect(renamedFile('notes.txt', 'notes.md')).toBe('notes.md')
    expect(renamedFile('.env', '.env.local')).toBe('.env.local')
  })

  it('leaves out the spaces around the name', () => {
    expect(renamedFile('a.md', '  My notes ')).toBe('My notes.md')
  })

  it('gives none for what is not the name of a file', () => {
    for (const name of ['', '  ', 'a/b', '/a', 'a/', '\0']) {
      expect(renamedFile('docs/a.md', name)).toBeNull()
      expect(renamedFile('docs/a.ts', name)).toBeNull()
    }
    expect(renamedFile('a.ts', '..')).toBeNull()
  })
})

describe('outermostEntries', () => {
  it('leaves out what a folder among them holds', () => {
    expect(outermostEntries(['src/a.ts', 'README.md', 'src/', 'src/deep/b.ts'])).toEqual([
      'README.md',
      'src/',
    ])
  })

  it('keeps each entry once', () => {
    expect(outermostEntries(['a.ts', 'a.ts', 'docs/', 'docs-old/'])).toEqual([
      'a.ts',
      'docs/',
      'docs-old/',
    ])
  })
})

describe('movesInto', () => {
  it('keeps the names of entries in the folder they go in', () => {
    expect(movesInto(['a.md', 'docs/b.md', 'docs/deep/'], 'src/')).toEqual([
      { from: 'a.md', to: 'src/a.md' },
      { from: 'docs/b.md', to: 'src/b.md' },
      { from: 'docs/deep/', to: 'src/deep/' },
    ])
    expect(movesInto(['docs/b.md', 'docs/deep/'], '')).toEqual([
      { from: 'docs/b.md', to: 'b.md' },
      { from: 'docs/deep/', to: 'deep/' },
    ])
  })

  it('leaves out those that stay: there already, in another of them, or their own folder', () => {
    expect(movesInto(['docs/a.md', 'b.md'], 'docs/')).toEqual([{ from: 'b.md', to: 'docs/b.md' }])
    expect(movesInto(['docs/', 'docs/a.md'], 'src/')).toEqual([{ from: 'docs/', to: 'src/docs/' }])
    expect(movesInto(['docs/'], 'docs/')).toEqual([])
    expect(movesInto(['docs/'], 'docs/deep/')).toEqual([])
    expect(movesInto(['docs/'], 'docs-old/')).toEqual([{ from: 'docs/', to: 'docs-old/docs/' }])
  })
})

describe('shownPath', () => {
  it('shows a folder without its last slash', () => {
    expect(shownPath('docs/deep/')).toBe('docs/deep')
    expect(shownPath('docs/a.md')).toBe('docs/a.md')
  })
})

describe('referencedEntry', () => {
  it('reads references from the folder of the document, as GitHub does', () => {
    expect(referencedEntry('docs/a.md', 'images/x.png')).toBe('docs/images/x.png')
    expect(referencedEntry('docs/a.md', './x.png')).toBe('docs/x.png')
    expect(referencedEntry('docs/a.md', '../assets/x.png')).toBe('assets/x.png')
    expect(referencedEntry('docs/a.md', '/assets/x.png')).toBe('assets/x.png')
    expect(referencedEntry('a.md', 'b.md')).toBe('b.md')
    expect(referencedEntry('docs/a.md', 'guides/')).toBe('docs/guides/')
  })

  it('leaves out the query and the fragment, and decodes escapes', () => {
    expect(referencedEntry('a.md', 'My%20Notes.md#usage')).toBe('My Notes.md')
    expect(referencedEntry('a.md', 'logo.png?raw=true')).toBe('logo.png')
    expect(referencedEntry('a.md', '%E4%B8%AD%E6%96%87.png')).toBe('中文.png')
    expect(referencedEntry('a.md', '100%.png')).toBe('100%.png')
  })

  it('names no entry for other references', () => {
    for (const reference of [
      'https://example.com/x.png',
      'mailto:someone@example.com',
      'data:image/png;base64,AAAA',
      '//example.com/x.png',
      'C:/x.png',
      '#usage',
      '?x',
      '',
      '/',
      '..',
      '../../x.png',
      'a%2Fb.png',
    ]) {
      expect(referencedEntry('docs/a.md', reference)).toBeNull()
    }
  })

  it('reads those of a document outside the folder from the folder that document is in', () => {
    expect(referencedEntry('/tmp/notes/a.md', 'images/x%20y.png')).toBe('/tmp/notes/images/x y.png')
    expect(referencedEntry('/tmp/notes/a.md', '/x.png')).toBe('/tmp/notes/x.png')
    expect(referencedEntry('C:/notes/a.md', './x.png')).toBe('C:/notes/x.png')
    expect(referencedEntry('/tmp/notes/a.md', '../x.png')).toBeNull()
    expect(referencedEntry('/tmp/notes/a.md', 'https://example.com/x.png')).toBeNull()
  })

  it('reads those of a document outside the folder from the project it is in', () => {
    for (const top of ['/work/app/', 'C:/work/app/', '//server/app/', '/']) {
      const document = `${top}docs/a.md`
      expect(referencedEntry(document, 'x.png', top)).toBe(`${top}docs/x.png`)
      expect(referencedEntry(document, '../images/x.png', top)).toBe(`${top}images/x.png`)
      expect(referencedEntry(document, '/images/x.png', top)).toBe(`${top}images/x.png`)
      expect(referencedEntry(document, '../../x.png', top)).toBeNull()
      expect(referencedEntry(document, '#usage', top)).toBeNull()
    }
  })
})

describe('entryReference', () => {
  it('refers to an entry from the folder of the document', () => {
    expect(entryReference('a.md', 'image.png')).toBe('image.png')
    expect(entryReference('docs/a.md', 'docs/image.png')).toBe('image.png')
    expect(entryReference('docs/a.md', 'docs/img/x.png')).toBe('img/x.png')
    expect(entryReference('docs/api/a.md', 'assets/x.png')).toBe('../../assets/x.png')
    expect(entryReference('docs/api/a.md', 'docs/x.png')).toBe('../x.png')
  })

  it('gives references that read back as the entry', () => {
    for (const [document, entry] of [
      ['docs/api/a.md', 'assets/x.png'],
      ['a.md', 'docs/b.md'],
      ['docs/a.md', 'docs/a.md'],
      ['/tmp/notes/a.md', '/tmp/notes/images/x.png'],
      ['C:/notes/a.md', 'C:/notes/x.png'],
    ] as const) {
      expect(referencedEntry(document, entryReference(document, entry))).toBe(entry)
    }
  })
})

describe('entryExtension', () => {
  it("gives the extension of an entry's name, in lowercase", () => {
    expect(entryExtension('assets/logo.SVG')).toBe('svg')
    expect(entryExtension('archive.tar.gz')).toBe('gz')
    expect(entryExtension('src/index.ts')).toBe('ts')
  })

  it('gives none for a name without one', () => {
    for (const entry of ['Makefile', '.env', 'src/.png', 'notes.', 'src/', '']) {
      expect(entryExtension(entry)).toBeNull()
    }
  })
})

describe('entryStem', () => {
  it("gives an entry's name without its extension", () => {
    expect(entryStem('assets/logo.SVG')).toBe('logo')
    expect(entryStem('archive.tar.gz')).toBe('archive.tar')
    expect(entryStem('README')).toBe('README')
    expect(entryStem('.env')).toBe('.env')
    expect(entryStem('ends with a dot.')).toBe('ends with a dot.')
  })
})

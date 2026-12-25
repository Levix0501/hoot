/**
 * What the `.gitignore` of a new repository leaves out in any folder: names
 * from GitHub's templates (https://github.com/github/gitignore) that no
 * folder uses for files of the user's own.
 */
const ANYWHERE = `# System files
.DS_Store
Thumbs.db
[Dd]esktop.ini

# Secrets
.env
.env.*
!.env.example
!.env.sample
!.env.template

# Dependencies
node_modules/
.venv/
venv/

# Caches
__pycache__/
.cache/
.dart_tool/
.gradle/
.mypy_cache/
.next/
.nuxt/
.output/
.parcel-cache/
.pytest_cache/
.ruff_cache/
.svelte-kit/
.turbo/
.vs/
DerivedData/
xcuserdata/
`

/**
 * The folders and files that building a project leaves in it, by the file
 * that tells such a project: names a folder of anything else may well use
 * for files of the user's own.
 */
const BUILT: ReadonlyArray<{ project: RegExp; leaves: readonly string[] }> = [
  { project: /^package\.json$/, leaves: ['dist/', 'out/', 'coverage/', '*.tsbuildinfo'] },
  { project: /^(pyproject\.toml|setup\.py)$/, leaves: ['build/', 'dist/', '*.egg-info/'] },
  { project: /^(Cargo\.toml|pom\.xml)$/, leaves: ['target/'] },
  {
    project: /^((build|settings)\.gradle(\.kts)?|pubspec\.yaml|CMakeLists\.txt)$/,
    leaves: ['build/'],
  },
  { project: /\.(cs|fs|vb)proj$/, leaves: ['bin/', 'obj/'] },
  { project: /^composer\.json$/, leaves: ['vendor/'] },
]

/** The `.gitignore` of a new repository of a folder with these files, by their paths in it. */
export function gitignoreFor(files: readonly string[]): string {
  const names = [...new Set(files.map((file) => file.slice(file.lastIndexOf('/') + 1)))]
  const built = new Set(
    BUILT.filter(({ project }) => names.some((name) => project.test(name))).flatMap(
      ({ leaves }) => leaves,
    ),
  )
  return built.size === 0 ? ANYWHERE : `${ANYWHERE}\n${section('Build output', [...built])}`
}

/** Lines of a `.gitignore` under a comment that says what they are. */
export function section(title: string, patterns: readonly string[]): string {
  return `# ${title}\n${patterns.join('\n')}\n`
}

/** The line of a `.gitignore` that leaves out one file or folder, by its path from there. */
export function ignoring(file: string): string {
  const escaped = file
    .replace(/[\\*?[]/g, String.raw`\$&`)
    // A line cannot hold these; `?` stands for any character.
    .replace(/[\r\n]/g, '?')
    // Git drops the spaces at the end of a line.
    .replace(/ $/, String.raw`\ `)
  return `/${escaped}`
}

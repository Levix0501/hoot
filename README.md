<div align="center">
  <img src=".github/assets/icon.png" width="128" height="128" alt="Hoot">
  <h1>Hoot</h1>
  <p><strong>Write it down. It gets done.</strong></p>
  <p>
    <a href="https://github.com/Levix0501/hoot/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/Levix0501/hoot?include_prereleases&amp;sort=semver&amp;label=release"></a>
    <a href="https://github.com/Levix0501/hoot/actions/workflows/release.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/Levix0501/hoot/release.yml?branch=main&amp;label=checks"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/Levix0501/hoot"></a>
  </p>
  <p>
    <a href="#download">Download</a> ·
    <a href="#getting-started">Getting started</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/screenshot-dark.png">
  <img alt="Hoot's Tasks page. On the left, a problem described in plain words has become an issue, ready for the queue. On the right, the tasks in order of whose move it is: one waits for an answer, two are finished, with buttons to merge and review them, two are being worked on, two are queued and three are done." src=".github/assets/screenshot-light.png">
</picture>

Hoot is a to-do list that coding agents work through. You write down what needs doing, an agent does
it on a branch of its own, and you decide what gets merged.

> [!NOTE]
> Hoot is in early alpha: expect rough edges and changes between versions. Windows support is a
> preview.

## Look after the list, not the agents

One agent is easy to keep up with. Five are not: each has to be started, watched and remembered, and
by the afternoon you no longer know which terminal was waiting for what. Hoot takes that over and
leaves you with the list.

A sentence in your own words becomes an issue, and the issue becomes a branch ready to merge. Every
task gets an agent and a Git worktree of its own, so several move at once without getting in each
other's way, or in yours.

None of them needs watching. The list is sorted by whose move it is, so what waits for you is always
at the top: a question, which you answer in the agent's own terminal, or a finished change. Read the
diff, click **Merge**, and leave the rest, conflicts and all, to the agent that made the change.

## Download

Get the latest version from [Releases](https://github.com/Levix0501/hoot/releases). From then on
Hoot tells you when a new one is out, and updates itself when you say so.

| Platform                   | File                       |
| -------------------------- | -------------------------- |
| macOS 13+, Apple silicon   | `Hoot-<version>-arm64.dmg` |
| macOS 13+, Intel           | `Hoot-<version>-x64.dmg`   |
| Windows 10+, x64 (preview) | `Hoot-Setup-<version>.exe` |

On Windows, Hoot needs [Git for Windows](https://git-scm.com/downloads/win). Hoot's installer is not
signed yet, so SmartScreen may warn you: click **More info**, then **Run anyway**. With Smart App
Control on, Windows blocks it.

Hoot for iOS and Android shows the same list, so you can add to it and answer agents away from your
desk. It is not in the app stores yet; for now you [build it yourself](CONTRIBUTING.md#phone-app).

## Getting started

1. Click **Add Project** and pick a project's folder.
2. In **Settings › Agents**, turn on the agent you use, or install one there: Claude Code, Codex,
   OpenCode, Antigravity CLI or Pi. They run on the subscription you already have, and most of them
   also on an API key you add in **Settings › Providers**.
3. In **Tasks**, say what needs doing. Once the issue reads right, click **Confirm** and pick an
   agent, which adds it to the queue.
4. Click **Start**. When the task is back at the top of the list, **Review** what changed and
   **Merge** it.

When you trust it with more, turn on **Auto-start** above the list, and Hoot starts what is queued
by itself, up to five tasks at a time.

> [!WARNING]
> YOLO mode is on by default: agents edit files and run commands without asking you first, as Claude
> Code does with `--dangerously-skip-permissions`. Turn it off in **Settings › Agents** to have them
> follow their own permission settings.

## Privacy

Hoot has no accounts, no telemetry and no server of its own. Your projects, tasks and settings stay
on your computer, except for what your agents send to their model providers, and your agents' own
configuration files stay as they are. Hoot goes online to update itself and your agents, and to read
the list of models from [models.dev](https://models.dev). A phone or another computer reaches it
only once you pair the two, over an encrypted connection straight from one to the other.

## Contributing

Bug reports, ideas and pull requests are welcome: [open an issue](https://github.com/Levix0501/hoot/issues)
to report a bug or suggest a change. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build Hoot,
run its checks and send a change. Please report security vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

Hoot is released under the [MIT License](LICENSE). The marks of the agents and model providers in
`src/renderer/assets` are their owners' trademarks and are not covered by this license.

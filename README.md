<div align="center">
  <img src=".github/assets/icon.png" width="128" height="128" alt="Hoot">
  <h1>Hoot</h1>
  <p><strong>See which coding agent needs you.</strong></p>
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
  <img alt="Hoot on a computer and on a phone. In the window, each project has a tab on top. On the left are the tasks of a shop, each with a light that shows how far its agent is, with buttons to merge and review those that are done, and below them the tasks that need you. In the middle, Claude Code has changed the shop's product page. On the right, that page is open in a browser tab, with a note for the agent on one of its elements. The phone shows the same tasks." src=".github/assets/screenshot-light.png">
</picture>

Hoot puts everything you do with coding agents on one workbench: say what you want, let agents build
it, look at the result and merge it. One step leads to the next, and you never leave the bench.

> [!NOTE]
> Hoot is young and changes quickly. On Windows it is a preview.

## One bench, not ten windows

Working with coding agents today is mostly carrying things around. The plan is in an issue tracker,
the agents are in terminals, the code is in an editor and the result is in a browser, and you spend
the day copying from one to the next.

In Hoot they share one bench and work together. A sentence in your own words becomes a task, and the
task puts an agent to work on a branch of its own. The page it builds opens beside it: point at what
looks wrong, say so, and the agent gets your note and the exact spot it is about. When it looks
right, read the diff and click **Merge**.

The agents on the bench are your own: the ones you already use, as many at a time as you like,
without getting in each other's way. They keep working when you close Hoot, and you can look in on
them from another computer or your phone.

## Download

Get the latest version from [Releases](https://github.com/Levix0501/hoot/releases/latest). From
then on Hoot downloads new ones by itself, and restarts into them when you say so.

| Platform                   | File                       |
| -------------------------- | -------------------------- |
| macOS 13+, Apple silicon   | `Hoot-<version>-arm64.dmg` |
| macOS 13+, Intel           | `Hoot-<version>-x64.dmg`   |
| Windows 10+, x64 (preview) | `Hoot-Setup-<version>.exe` |

On Windows, Hoot needs [Git for Windows](https://git-scm.com/downloads/win). The installer lets you
choose the folder Hoot goes in and installs it for your Windows account; start it as administrator
to install it for all users. Hoot's installer is not signed yet, so SmartScreen may warn you: click
**More info**, then **Run anyway**. With Smart App Control on, Windows blocks it.

With Hoot for iOS and Android you look in on your agents, answer them and add tasks away from your
desk. It is not in the app stores yet; for now you [build it yourself](CONTRIBUTING.md#phone-app).

## Getting started

1. Click **Create Project** and pick a folder, or give the address of a Git repository to clone.
2. Hoot finds the agents you have: Claude Code, Codex, OpenCode, Antigravity CLI, Pi and DeepSeek
   Harness. Without one, install it in **Settings › Harnesses**. They run on the subscription you
   already have, and most of them also on an API key you add in **Settings › Providers**.
3. Click **New task** and say what needs doing. Have **Generate** write its title, pick an agent and
   click **Start**: it works on a branch of its own. Or click **+** beside the project to work with
   an agent yourself.
4. When the agent is finished, **Review** what changed, **Merge** it, and click **Done**.

> [!WARNING]
> YOLO mode is on by default: agents edit files and run commands without asking you first, as Claude
> Code does with `--dangerously-skip-permissions`. Turn it off in **Settings › Agents** to have them
> follow their own permission settings.

## Privacy

Hoot has no accounts, no telemetry and no server of its own. Your projects, tasks and settings stay
on your computer, except for what your agents send to their model providers, and your agents' own
configuration files stay as they are. Hoot goes online to update itself and your agents, to download
the skills you add and their updates, and to read the list of models from
[models.dev](https://models.dev). A phone or another computer reaches it only once you pair the two,
over a connection encrypted from one to the other, straight or through a [relay](relay/README.md)
that you run yourself.

## Contributing

Bug reports, ideas and pull requests are welcome: [open an issue](https://github.com/Levix0501/hoot/issues)
to report a bug or suggest a change. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build Hoot,
run its checks and send a change. Please report security vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

Hoot is released under the [MIT License](LICENSE). The marks of the agents and model providers in
`src/renderer/assets` are their owners' trademarks and are not covered by this license.

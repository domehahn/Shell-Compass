# Shell Compass

[![Tests](https://github.com/domehahn/Shell-Compass/actions/workflows/test.yml/badge.svg)](https://github.com/domehahn/Shell-Compass/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Orca 1.4.308+](https://img.shields.io/badge/Orca-1.4.308%2B-5b5bd6.svg)](https://www.onorca.dev)
![Windows and macOS](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)
![No dependencies](https://img.shields.io/badge/dependencies-none-brightgreen.svg)

**Always see where your shell is.** Shell Compass is a file explorer panel for [Orca](https://www.onorca.dev) that
follows the terminal you are working in, plus a list of folders to choose from while you type `cd`.

[Deutsche Anleitung](README.de.md)

```text
PS C:\> cd dev
<2/4>                                             <Compass(2/4)>
> cd backup                                            [Compass]
> cd dev                                               [Compass]
> cd 'Program Files'                                   [Compass]
> cd Windows                                           [Compass]
```

## Features

- **Follows `cd`:** the panel shows the new folder about half a second later.
- **Follows your tabs:** switch to another terminal or pane and the panel goes along.
- **Follows Claude Code:** in a terminal that runs Claude Code, the panel shows the session's folder.
- **Stays out of the way:** browse freely; the panel moves only when the terminal or its folder changes.
- **Suggests folders for `cd`:** pick the next folder with the arrow keys. Optional, see below.

## Install the panel

You need Orca 1.4.308 or newer with plugins turned on (Settings → Plugins).

```sh
orca plugin install domehahn/Shell-Compass
```

Orca lists the access the plugin asks for and prints the command that approves it. Then open **Shell Compass** in the
right sidebar.

## Turn on folder suggestions

A plugin cannot draw inside a terminal, so the shell shows this list itself. Clone this repository and add one line to
your shell profile. It then works in every terminal, not only in Orca.

**PowerShell 7.2 or newer**: run this once with your own path, then open a new terminal:

```powershell
$null = New-Item -ItemType Directory -Force (Split-Path $PROFILE.CurrentUserAllHosts)
Add-Content $PROFILE.CurrentUserAllHosts "`n. 'C:\path\to\Shell-Compass\shell\shell-compass.ps1'"
```

**zsh**: add to `~/.zshrc`:

```sh
source ~/path/to/Shell-Compass/shell/shell-compass.zsh
```

Type `cd` and a space. <kbd>↓</kbd> and <kbd>↑</kbd> choose, <kbd>Enter</kbd> goes there. To go deeper first, type
`\` (PowerShell) or `/` (zsh) after a choice. What you type is never changed unless you choose something.

Good to know:

- In PowerShell the list replaces the grey suggestions from your history. Add `-WithHistory` to the line in your profile to see both,
  for every command.
- The first start in PowerShell compiles the suggestions, which takes a few seconds. The result is kept in
  `%LOCALAPPDATA%\shell-compass`.
- Windows PowerShell 5.1 cannot show a list while you type. There, <kbd>Tab</kbd> opens a menu instead.

## How it works

| Question | Windows | macOS |
| --- | --- | --- |
| Which tab is in front? | Orca's command line tool | the same |
| Which folder? | newest prompt in the terminal's output | the shell's working directory (`ps`, `lsof`) |
| Claude Code | the session's log in `~/.claude` | the same |

While the panel is visible, the folder is checked twice a second. With several terminals in a workspace, the front tab
is checked about every 1.5 seconds, which costs roughly a third of one CPU core (measured on Windows). Nothing runs
while the panel is hidden.

## Security

The panel's worker runs with the rights of your user account. It

- opens no network connections of its own and has no dependencies,
- starts only Orca's command line tool and system programs, by their full path,
- shows files outside your workspaces in Explorer or Finder instead of opening them, so a double click never runs a
  program,
- ignores network paths in terminal output, so text in a terminal cannot make it contact a server,
- reads terminal output and Claude Code logs to find the folder, and neither stores nor sends them.

Suggested folder names are quoted, so a folder called `$(something)` is only ever a name.

## Limits

- **Windows:** the prompt has to start with the path, as it does by default. With Oh My Posh, Starship or your own
  `prompt` function the panel does not follow. Git Bash, WSL and network paths are not followed.
- **macOS:** PowerShell is not followed, nor is a second shell started inside the first. The parts that use the system
  are tested on macOS; the whole plugin has not been tried in Orca on a Mac yet.
- SSH terminals are not followed.
- With an editor tab in front, Orca reports the first terminal as active, so the panel can jump there. Files opened
  from the panel are not affected.

## Develop

```sh
orca plugin validate .
orca plugin test .                      # panel and worker
pwsh -NoProfile -File tests/cd-predictor.ps1
python3 tests/cd_zsh.py                 # needs zsh
node tests/macos.mjs                    # macOS only
```

## License and credits

[MIT](LICENSE). The idea comes from [Folder Tree](https://github.com/BohdanChuprynka/orca-folder-tree) by Bohdan
Chuprynka; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Shell Compass is an independent project and is not
affiliated with Orca or Folder Tree.

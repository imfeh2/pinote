# Pinote

[English](./README.md) | [简体中文](./README.zh-CN.md)

[![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri&logoColor=white)](https://github.com/tauri-apps/tauri)
[![Release](https://img.shields.io/github/v/release/imfeh2/pinote?display_name=tag&sort=semver)](https://github.com/imfeh2/pinote/releases/latest)
[![CI](https://github.com/imfeh2/pinote/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/imfeh2/pinote/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/imfeh2/pinote)](./LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-24292f)](#installation)

Pinote is a lightweight floating Markdown note app for desktop. Keep multiple notes close at hand for TODOs, code snippets, and temporary ideas without leaving your current workspace.

https://github.com/user-attachments/assets/69cefbd0-77a1-4144-973d-2c21055058da

## Installation

Download the latest version from [GitHub Releases](https://github.com/imfeh2/pinote/releases/latest).

| Platform | Recommended Package               |
| -------- | --------------------------------- |
| Windows  | WinGet, `.msi`, or `.exe`         |
| macOS    | `.dmg` for Apple Silicon or Intel |
| Linux    | `.AppImage`, `.deb`, or `.rpm`    |

Windows users can install Pinote with WinGet:

```powershell
winget install ImFeH2.Pinote
```

Pinote checks for updates when it starts.

## Features

- **Markdown Notes** — Edit Markdown in a lightweight, full-featured WYSIWYG editor, with multiple notes open at once.
- **Safe Saving** — Every note is saved before Pinote quits, a failed save never discards your changes, and edits made in other apps are picked up when it is safe.
- **Window States** — Set always-on-top, read-only, opacity, position, size, and visibility for each note.
- **Window Shortcuts** — Create notes, restore hidden notes, show all hidden notes, or toggle the current visible set.
- **Custom Controls** — Change keyboard shortcuts, wheel modifiers, the mouse buttons used to move windows, and which items the note menu shows and in what order.
- **Session Restore** — Restore window state, scroll position, and the last visible set after restarting Pinote.
- **History Search** — Find and reopen previous notes by path or content.
- **Appearance** — Choose the theme, interface language, and any installed font, then fine-tune typography, spacing, and glass effects.
- **Desktop Integration** — Use tray controls, launch at startup, and control Pinote from the command line. Windows also supports File Explorer context menus and Markdown file association.
- **Backup** — Back up all notes, settings, and history to a single ZIP file.
- **Updates** — Check for updates automatically at startup or manually from Settings.

## Keyboard Shortcuts

| Default Shortcut             | Action                |
| ---------------------------- | --------------------- |
| `Alt / Option + S`           | Restore hidden notes  |
| `Alt / Option + Shift + H`   | Show all hidden notes |
| `Alt / Option + D`           | Show or hide notes    |
| `Alt / Option + C`           | New note              |
| `Alt / Option + A`           | Toggle always on top  |
| `Alt / Option + R`           | Toggle read-only mode |
| `Ctrl / Control + Shift + D` | Toggle theme          |
| `Esc`                        | Hide note             |
| `Ctrl / Control + Shift + W` | Close note            |

Shortcuts can be changed in Settings. New note, restore hidden notes, show all hidden notes, and show or hide notes are global shortcuts that work from other apps.

## Mouse Interactions

| Default Interaction        | Action                               |
| -------------------------- | ------------------------------------ |
| `Alt / Option + Wheel`     | Resize the window around the pointer |
| `Ctrl / Control + Wheel`   | Adjust note opacity                  |
| Middle click               | Toggle always on top                 |
| Middle drag                | Move the note window                 |
| `Alt / Option` + Left drag | Move the note window                 |
| Right click                | Open the note menu                   |

These interactions can be changed in Settings: each wheel action can use a different modifier or be turned off, middle drag and right drag can each be turned on or off, and left drag can use Alt / Option, Ctrl / Control, or Meta / Command, or be turned off. When right drag is on, a right click still opens the note menu.

## CLI

Run `pinote help` to see all commands and options.

| Command            | Action                                                       |
| ------------------ | ------------------------------------------------------------ |
| `pinote <file>...` | Open `.md` or `.markdown` files, each in its own note window |
| `pinote new`       | New note                                                     |
| `pinote restore`   | Restore hidden notes                                         |
| `pinote show-all`  | Show all hidden notes                                        |
| `pinote toggle`    | Show or hide notes                                           |

If a file is already open, Pinote focuses the existing window. `new`, `restore`, `show-all`, and `toggle` do the same as the global shortcuts and start Pinote first if it is not running. Bind them as shortcuts in your desktop environment where global shortcuts are unavailable, such as on Wayland.

## Development

```bash
pnpm install
pnpm tauri dev
pnpm tauri build
```
